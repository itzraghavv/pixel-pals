package av

import (
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func TestLoad(t *testing.T) {
	secret := strings.Repeat("s", 32)
	for _, v := range []struct {
		url, key, secret string
		on, ok           bool
	}{
		{ok: true},
		{url: "/livekit", ok: true},
		{url: "/livekit", key: "k", secret: secret, on: true, ok: true},
		{url: "ws://localhost:7880", key: "k", secret: secret, on: true, ok: true},
		{url: "", key: "k", secret: secret},
		{url: "//elsewhere.example", key: "k", secret: secret},
		{url: "https://livekit.example", key: "k", secret: secret},
		{url: "/livekit", key: "k", secret: "short"},
		{url: "/livekit", secret: secret},
	} {
		t.Setenv("LIVEKIT_URL", v.url)
		t.Setenv("LIVEKIT_API_KEY", v.key)
		t.Setenv("LIVEKIT_API_SECRET", v.secret)
		c, err := Load()
		if (err == nil) != v.ok || (c != nil) != v.on {
			t.Errorf("Load(%+v) = %v, %v", v, c, err)
		}
	}
}

func TestToken(t *testing.T) {
	c := Config{URL: "/livekit", Key: "pals", Secret: strings.Repeat("s", 32)}
	now := time.Now()
	raw, err := c.Token("abc", "user-1", "ada", now)
	if err != nil {
		t.Fatal(err)
	}
	var got claims
	if _, err := jwt.ParseWithClaims(raw, &got, func(*jwt.Token) (any, error) { return []byte(c.Secret), nil }); err != nil {
		t.Fatal(err)
	}
	v := got.Video
	if got.Issuer != "pals" || got.Subject != "user-1" || got.Name != "ada" || v.Room != "space:abc" ||
		!v.RoomJoin || !v.CanPublish || !v.CanSubscribe || v.CanPublishData ||
		strings.Join(v.CanPublishSources, ",") != "camera,microphone" {
		t.Fatalf("unexpected claims: %+v", got)
	}
	if ttl := got.ExpiresAt.Sub(now); ttl > TokenTTL || ttl < TokenTTL-time.Second {
		t.Fatalf("unexpected lifetime: %s", ttl)
	}
}
