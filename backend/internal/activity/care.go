package activity

import (
	"context"
	"time"

	"github.com/redis/go-redis/v9"
)

// careCooldown limits how often one person's care earns a given pal experience.
const careCooldown = 4 * time.Hour

// Care remembers who recently looked after which pal.
type Care struct{ Client *redis.Client }

// Claim reports whether this care is the first of its kind within the cooldown.
func (c Care) Claim(ctx context.Context, carer, owner, action string) (bool, error) {
	return c.Client.SetNX(ctx, "pal:care:"+carer+":"+owner+":"+action, 1, careCooldown).Result()
}
