// Package activity keeps short-lived limits in Redis, shared by every realtime node.
package activity

import (
	"context"
	"time"

	"github.com/redis/go-redis/v9"
)

// careCooldown limits how often one person's care earns a given pal experience.
const careCooldown = 4 * time.Hour

// chatCooldown limits how often chatting earns experience, also across connections.
const chatCooldown = time.Minute

// Care remembers who recently looked after which pal.
type Care struct{ Client *redis.Client }

// Claim reports whether this care is the first of its kind within the cooldown.
func (c Care) Claim(ctx context.Context, carer, owner, action string) (bool, error) {
	return c.Client.SetNX(ctx, "pal:care:"+carer+":"+owner+":"+action, 1, careCooldown).Result()
}

// ClaimChat reports whether this person has not earned from chat within the cooldown.
func (c Care) ClaimChat(ctx context.Context, userID string) (bool, error) {
	return c.Client.SetNX(ctx, "pal:chat:"+userID, 1, chatCooldown).Result()
}
