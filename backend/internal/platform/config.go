package platform

import (
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Port, DatabaseURL, RedisURL, JWTSecret, Env                           string
	Origins                                                               []string
	Compat, AllowAdmin                                                    bool
	S3Endpoint, S3Region, S3Bucket, S3AccessKey, S3SecretKey, S3PublicURL string
}

func Load() (Config, error) {
	return load("HTTP_PORT", "8080")
}

type RealtimeConfig struct {
	Config
	AllowOverlap    bool
	ProximityRadius int
	// The AI host is off unless HostKey is set.
	HostKey, HostModel string
	HostDailyLimit     int
}

func LoadRealtime() (RealtimeConfig, error) {
	base, err := load("REALTIME_PORT", "8081")
	c := RealtimeConfig{Config: base}
	if err != nil {
		return c, err
	}
	c.AllowOverlap, err = strconv.ParseBool(env("ALLOW_TILE_OVERLAP", "true"))
	if err != nil {
		return c, fmt.Errorf("ALLOW_TILE_OVERLAP: %w", err)
	}
	c.ProximityRadius, err = strconv.Atoi(env("PROXIMITY_RADIUS", "3"))
	if err != nil || c.ProximityRadius < 0 || c.ProximityRadius > 1000 {
		return c, fmt.Errorf("PROXIMITY_RADIUS must be between 0 and 1000")
	}
	// Its own variable, so a key exported for another tool is never spent by accident.
	c.HostKey, c.HostModel = strings.TrimSpace(os.Getenv("AI_HOST_API_KEY")), os.Getenv("AI_HOST_MODEL")
	c.HostDailyLimit, err = strconv.Atoi(env("AI_HOST_DAILY_LIMIT", "100"))
	if err != nil || c.HostDailyLimit < 0 {
		return c, fmt.Errorf("AI_HOST_DAILY_LIMIT must be zero or more")
	}
	return c, nil
}

// LoadStorage reads the object storage settings and web origins without validating them.
func LoadStorage() Config {
	return Config{
		Origins:     strings.FieldsFunc(os.Getenv("CORS_ORIGINS"), func(r rune) bool { return r == ',' }),
		S3Endpoint:  os.Getenv("S3_ENDPOINT"),
		S3Region:    env("S3_REGION", "us-east-1"),
		S3Bucket:    os.Getenv("S3_BUCKET"),
		S3AccessKey: os.Getenv("S3_ACCESS_KEY"),
		S3SecretKey: os.Getenv("S3_SECRET_KEY"),
		S3PublicURL: os.Getenv("S3_PUBLIC_URL"),
	}
}

func load(portKey, defaultPort string) (Config, error) {
	c := LoadStorage()
	c.Port = env(portKey, defaultPort)
	c.DatabaseURL, c.RedisURL, c.JWTSecret = os.Getenv("DATABASE_URL"), os.Getenv("REDIS_URL"), os.Getenv("JWT_SECRET")
	c.Env = env("APP_ENV", "production")
	var err error
	if c.Compat, err = strconv.ParseBool(env("COMPAT_V0", "false")); err != nil {
		return c, fmt.Errorf("COMPAT_V0: %w", err)
	}
	if c.AllowAdmin, err = strconv.ParseBool(env("ALLOW_ADMIN_SIGNUP", "false")); err != nil {
		return c, fmt.Errorf("ALLOW_ADMIN_SIGNUP: %w", err)
	}
	if c.AllowAdmin && c.Env != "development" {
		return c, fmt.Errorf("ALLOW_ADMIN_SIGNUP requires APP_ENV=development")
	}
	if len(c.JWTSecret) < 32 {
		return c, fmt.Errorf("JWT_SECRET must have at least 32 bytes")
	}
	for name, value := range map[string]string{"DATABASE_URL": c.DatabaseURL, "REDIS_URL": c.RedisURL} {
		u, e := url.Parse(value)
		if e != nil || u.Host == "" {
			return c, fmt.Errorf("%s must be a connection URL", name)
		}
	}
	port, e := strconv.Atoi(c.Port)
	if e != nil || port < 1 || port > 65535 {
		return c, fmt.Errorf("invalid %s", portKey)
	}
	for i, o := range c.Origins {
		c.Origins[i] = strings.TrimSpace(o)
		u, e := url.Parse(c.Origins[i])
		if e != nil || u.Host == "" || u.Scheme != "http" && u.Scheme != "https" {
			return c, fmt.Errorf("invalid CORS_ORIGINS")
		}
	}
	return c, nil
}
func env(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
