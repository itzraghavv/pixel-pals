package activity

import (
	"context"
	"time"

	"github.com/redis/go-redis/v9"
)

// HostCooldown is how long one person waits between questions to the AI host.
const HostCooldown = 30 * time.Second

// HostPersonDaily keeps one person from using up the day's answers for everyone.
const HostPersonDaily = 20

// HostClaim says whether a question may be sent to the model.
type HostClaim int

const (
	HostAllowed     HostClaim = iota
	HostTooSoon               // This person asked within HostCooldown.
	HostSpent                 // Today's limit is used up.
	HostPersonSpent           // This person has had HostPersonDaily answers today.
)

// The check and the count run together, so replicas cannot overshoot the limit.
var claimHost = redis.NewScript(`
if tonumber(redis.call('GET',KEYS[1]) or '0') >= tonumber(ARGV[1]) then return 2 end
if tonumber(redis.call('GET',KEYS[3]) or '0') >= tonumber(ARGV[3]) then return 3 end
if not redis.call('SET',KEYS[2],1,'NX','PX',ARGV[2]) then return 1 end
if redis.call('INCR',KEYS[1]) == 1 then redis.call('EXPIRE',KEYS[1],172800) end
if redis.call('INCR',KEYS[3]) == 1 then redis.call('EXPIRE',KEYS[3],172800) end
return 0`)

// HostBudget caps what the AI host spends, across every realtime node.
type HostBudget struct {
	Client *redis.Client
	Daily  int // Model calls per UTC day.
}

func (b HostBudget) Claim(ctx context.Context, userID string) (HostClaim, error) {
	day := time.Now().UTC().Format(time.DateOnly)
	keys := []string{"aihost:calls:" + day, "aihost:user:" + userID, "aihost:calls:" + day + ":" + userID}
	n, err := claimHost.Run(ctx, b.Client, keys, b.Daily, HostCooldown.Milliseconds(), HostPersonDaily).Int()
	return HostClaim(n), err
}
