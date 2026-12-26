package realtime

import "slices"

// emotes is the whole set, so the message cannot carry free text.
var emotes = []string{"👋", "👍", "❤️", "😂", "🎉", "🤔"}

type emoteRequest struct {
	Emoji string `json:"emoji"`
}

func (e emoteRequest) valid() bool { return slices.Contains(emotes, e.Emoji) }

// emote shows a reaction to everyone, the sender included. Nothing is kept.
func (r *room) emote(c *client, in emoteRequest) {
	player, exists := r.players[c.UserID]
	if !exists || player.client != c {
		return
	}
	r.broadcast("", message{"emote", map[string]string{"userId": c.UserID, "emoji": in.Emoji}})
}
