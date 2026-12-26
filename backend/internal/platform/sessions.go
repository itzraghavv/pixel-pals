package platform

import (
	"context"
	"log/slog"
	"time"

	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

// SweepSessions deletes expired refresh tokens now and then once per interval, until ctx ends.
// Nothing reads a token after it expires, and every renewal adds a row.
func SweepSessions(ctx context.Context, q db.Querier, interval time.Duration, log *slog.Logger) {
	tick := time.NewTicker(interval)
	defer tick.Stop()
	for {
		work, cancel := context.WithTimeout(ctx, time.Minute)
		deleted, e := q.DeleteExpiredRefresh(work)
		cancel()
		if e != nil && ctx.Err() == nil {
			log.Error("could not delete expired sessions", "error", e)
		} else if deleted > 0 {
			log.Info("deleted expired sessions", "count", deleted)
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}
