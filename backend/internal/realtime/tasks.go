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

func (s *Server) startTasks() {
	s.tasks = tasks{queue: make(chan func(context.Context) error, taskQueueSize), done: make(chan struct{})}
	s.tasks.ctx, s.tasks.cancel = context.WithCancel(context.Background())
	go func() {
		defer close(s.tasks.done)
		for task := range s.tasks.queue {
			ctx, cancel := context.WithTimeout(s.tasks.ctx, taskTimeout)
			if err := task(ctx); err != nil {
				s.metrics.tasksLost.Inc()
				s.log.Error("realtime background write failed", "error", err)
			}
			cancel()
		}
	}()
}

// later never blocks: a full queue drops the write and counts it.
func (s *Server) later(task func(context.Context) error) {
	select {
	case s.tasks.queue <- task:
	default:
		s.metrics.tasksLost.Inc()
		s.log.Warn("realtime background queue full")
	}
}

// drainTasks runs after every room has stopped.
func (s *Server) drainTasks() {
	timer := time.AfterFunc(taskDrainTimeout, s.tasks.cancel)
	defer timer.Stop()
	defer s.tasks.cancel()
	close(s.tasks.queue)
	<-s.tasks.done
}
