package activity

import (
	"context"
	"time"

	"github.com/redis/go-redis/v9"
)

// HostCooldown is how long one person waits between questions to the AI host.
const HostCooldown = 30 * time.Second

// HostClaim says whether a question may be sent to the model.
type HostClaim int

const (
	HostAllowed HostClaim = iota
	HostTooSoon           // This person asked within HostCooldown.
	HostSpent             // Today's limit is used up.
)

// The check and the count run together, so replicas cannot overshoot the limit.
var claimHost = redis.NewScript(`
if tonumber(redis.call('GET',KEYS[1]) or '0') >= tonumber(ARGV[1]) then return 2 end
if not redis.call('SET',KEYS[2],1,'NX','PX',ARGV[2]) then return 1 end
if redis.call('INCR',KEYS[1]) == 1 then redis.call('EXPIRE',KEYS[1],172800) end
return 0`)

// HostBudget caps what the AI host spends, across every realtime node.
type HostBudget struct {
	Client *redis.Client
	Daily  int // Model calls per UTC day.
}

func (b HostBudget) Claim(ctx context.Context, userID string) (HostClaim, error) {
	keys := []string{"aihost:calls:" + time.Now().UTC().Format(time.DateOnly), "aihost:user:" + userID}
	n, err := claimHost.Run(ctx, b.Client, keys, b.Daily, HostCooldown.Milliseconds()).Int()
	return HostClaim(n), err
}
