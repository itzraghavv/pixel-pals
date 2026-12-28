// Package av mints the LiveKit access tokens behind nearby voice and video.
package av

import (
	"fmt"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// TokenTTL bounds how long a token can start a connection.
const TokenTTL = time.Hour

// Config points at a LiveKit server.
type Config struct {
	// URL is what browsers connect to: a ws(s) URL, or a path on the web origin such as /livekit.
	URL, Key, Secret string
}

// Load returns nil when no LiveKit variable is set, which turns voice and video off.
func Load() (*Config, error) {
	c := Config{URL: os.Getenv("LIVEKIT_URL"), Key: os.Getenv("LIVEKIT_API_KEY"), Secret: os.Getenv("LIVEKIT_API_SECRET")}
	if c.Key == "" && c.Secret == "" {
		return nil, nil
	}
	u, err := url.Parse(c.URL)
	relative := strings.HasPrefix(c.URL, "/") && !strings.HasPrefix(c.URL, "//")
	if err != nil || !relative && (u.Host == "" || u.Scheme != "ws" && u.Scheme != "wss") {
		return nil, fmt.Errorf("LIVEKIT_URL must be a ws or wss URL, or a path")
	}
	if c.Key == "" || len(c.Secret) < 32 {
		return nil, fmt.Errorf("LIVEKIT_API_KEY and a LIVEKIT_API_SECRET of at least 32 bytes are required")
	}
	return &c, nil
}

// Room is the one LiveKit room a space has.
func Room(spaceID string) string { return "space:" + spaceID }

type videoGrant struct {
	Room              string   `json:"room"`
	RoomJoin          bool     `json:"roomJoin"`
	CanPublish        bool     `json:"canPublish"`
	CanSubscribe      bool     `json:"canSubscribe"`
	CanPublishData    bool     `json:"canPublishData"`
	CanPublishSources []string `json:"canPublishSources"`
}

type claims struct {
	Name  string     `json:"name"`
	Video videoGrant `json:"video"`
	jwt.RegisteredClaims
}

// Token lets one user publish a camera and microphone in one space's room, and nothing else.
func (c Config) Token(spaceID, userID, name string, now time.Time) (string, error) {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims{
		Name: name,
		Video: videoGrant{
			Room: Room(spaceID), RoomJoin: true, CanPublish: true, CanSubscribe: true,
			CanPublishSources: []string{"camera", "microphone"},
		},
		RegisteredClaims: jwt.RegisteredClaims{
			Issuer: c.Key, Subject: userID,
			NotBefore: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(TokenTTL)),
		},
	}).SignedString([]byte(c.Secret))
}
