package realtime

import (
	"context"
	"time"
)

const (
	taskQueueSize    = 4096
	taskTimeout      = 2 * time.Second
	taskDrainTimeout = 5 * time.Second
)

// tasks runs side effects in order, away from the room goroutines, so that a slow
// PostgreSQL or Redis delays records and never movement.
type tasks struct {
	queue  chan func(context.Context) error
	done   chan struct{}
	ctx    context.Context
	cancel context.CancelFunc
}

func (s *Server) startTasks() *tasks {
	t := &tasks{queue: make(chan func(context.Context) error, taskQueueSize), done: make(chan struct{})}
	t.ctx, t.cancel = context.WithCancel(context.Background())
	go func() {
		defer close(t.done)
		for task := range t.queue {
			ctx, cancel := context.WithTimeout(t.ctx, taskTimeout)
			if err := task(ctx); err != nil {
				s.metrics.tasksLost.Inc()
				s.log.Error("realtime background write failed", "error", err)
			}
			cancel()
		}
	}()
	return t
}

// later never blocks: a full queue drops the write, counts it and returns false.
func (s *Server) later(task func(context.Context) error) bool { return s.enqueue(s.tasks, task) }

func (s *Server) enqueue(t *tasks, task func(context.Context) error) bool {
	select {
	case t.queue <- task:
		return true
	default:
		s.metrics.tasksLost.Inc()
		s.log.Warn("realtime background queue full")
		return false
	}
}

// drain runs after every room has stopped.
func (t *tasks) drain() {
	timer := time.AfterFunc(taskDrainTimeout, t.cancel)
	defer timer.Stop()
	defer t.cancel()
	close(t.queue)
	<-t.done
}
