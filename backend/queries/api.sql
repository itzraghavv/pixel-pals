-- name: CreateUser :exec
INSERT INTO users(id,username,password_hash,role) VALUES($1,$2,$3,$4);
-- name: UserByUsername :one
SELECT * FROM users WHERE username=$1;
-- name: UserByID :one
SELECT * FROM users WHERE id=$1;
-- name: UpdatePassword :exec
UPDATE users SET password_hash=$2 WHERE id=$1;
-- name: SetAvatar :exec
UPDATE users SET avatar_id=$2 WHERE id=$1;
-- name: BulkMetadata :many
SELECT u.id AS user_id, COALESCE(a.image_url,'')::text AS image_url FROM users u LEFT JOIN avatars a ON a.id=u.avatar_id WHERE u.id=ANY($1::text[]) ORDER BY u.id;
-- name: ListAvatars :many
SELECT * FROM avatars WHERE deleted_at IS NULL ORDER BY id;
-- name: GetAvatar :one
SELECT * FROM avatars WHERE id=$1;
-- name: CreateAvatar :exec
INSERT INTO avatars(id,name,image_url) VALUES($1,$2,$3);
-- name: DeleteAvatar :execrows
UPDATE avatars SET deleted_at=now() WHERE id=$1 AND deleted_at IS NULL;
-- name: ListElements :many
SELECT * FROM elements WHERE deleted_at IS NULL ORDER BY id;
-- name: GetElement :one
SELECT * FROM elements WHERE id=$1;
-- name: CreateElement :exec
INSERT INTO elements(id,width,height,static,image_url) VALUES($1,$2,$3,$4,$5);
-- name: UpdateElement :execrows
UPDATE elements SET image_url=$2 WHERE id=$1 AND deleted_at IS NULL;
-- name: DeleteElement :execrows
UPDATE elements SET deleted_at=now() WHERE id=$1 AND deleted_at IS NULL;
-- name: CountSpaceElement :one
SELECT count(*) FROM space_elements WHERE space_id=$1 AND element_id=$2;
-- name: ListMaps :many
SELECT * FROM maps ORDER BY id;
-- name: GetMap :one
SELECT * FROM maps WHERE id=$1;
-- name: CreateMap :exec
INSERT INTO maps(id,name,width,height,thumbnail_url) VALUES($1,$2,$3,$4,$5);
-- name: CreateMapElement :exec
INSERT INTO map_elements(id,map_id,element_id,x,y) VALUES($1,$2,$3,$4,$5);
-- name: GetMapElements :many
SELECT * FROM map_elements WHERE map_id=$1 ORDER BY id;
-- name: CreateSpace :exec
INSERT INTO spaces(id,name,width,height,thumbnail_url,creator_id) VALUES($1,$2,$3,$4,$5,$6);
-- name: ListSpaces :many
SELECT * FROM spaces WHERE creator_id=$1 ORDER BY id;
-- name: GetSpace :one
SELECT * FROM spaces WHERE id=$1;
-- name: LockSpace :one
SELECT * FROM spaces WHERE id=$1 FOR UPDATE;
-- name: DeleteSpace :exec
DELETE FROM spaces WHERE id=$1;
-- name: GetSpaceElements :many
SELECT se.id,se.element_id,se.x,se.y,e.width,e.height,e.static,e.image_url FROM space_elements se JOIN elements e ON e.id=se.element_id WHERE se.space_id=$1 ORDER BY se.id;
-- name: GetPlacement :one
SELECT * FROM space_elements WHERE id=$1;
-- name: CreatePlacement :exec
INSERT INTO space_elements(id,space_id,element_id,x,y) VALUES($1,$2,$3,$4,$5);
-- name: DeletePlacement :exec
DELETE FROM space_elements WHERE id=$1;
-- name: AddMember :exec
INSERT INTO space_members(space_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT DO NOTHING;
-- name: IsMember :one
SELECT EXISTS(SELECT 1 FROM space_members WHERE space_id=$1 AND user_id=$2);
-- name: CreateInvite :exec
INSERT INTO space_invites(token_hash,space_id,expires_at) VALUES($1,$2,$3);
-- name: GetInvite :one
SELECT * FROM space_invites WHERE token_hash=$1 AND expires_at>now();
-- name: CreateRefresh :exec
INSERT INTO refresh_tokens(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,$4);
-- name: ConsumeRefresh :one
UPDATE refresh_tokens SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now() RETURNING user_id;
-- name: RevokeRefresh :exec
UPDATE refresh_tokens SET revoked_at=now() WHERE token_hash=$1;
-- name: EnqueueSpaceEvent :exec
INSERT INTO space_events(space_id) VALUES($1);
-- name: PendingEvents :many
SELECT * FROM space_events ORDER BY id LIMIT 100;
-- name: DeleteEvent :exec
DELETE FROM space_events WHERE id=$1;
-- name: GetSpaceAreaTiles :many
SELECT x, y, area_id FROM space_area_tiles WHERE space_id=$1;
-- name: CreateChatMessages :exec
INSERT INTO chat_messages(id,space_id,user_id,body,created_at)
SELECT unnest(sqlc.arg(ids)::text[]), sqlc.arg(space_id)::text, unnest(sqlc.arg(user_ids)::text[]), unnest(sqlc.arg(bodies)::text[]), unnest(sqlc.arg(created_ats)::timestamptz[]);
-- name: TrimChatMessages :exec
DELETE FROM chat_messages c WHERE c.space_id=$1 AND c.id < (SELECT k.id FROM chat_messages k WHERE k.space_id=$1 ORDER BY k.id DESC OFFSET 199 LIMIT 1);
-- name: ListChatMessages :many
SELECT c.id,c.user_id,u.username,c.body,c.created_at FROM chat_messages c JOIN users u ON u.id=c.user_id
WHERE c.space_id=$1 AND (sqlc.arg(before)::text='' OR c.id < sqlc.arg(before)::text) ORDER BY c.id DESC LIMIT $2;
-- name: ListSharedSpaces :many
SELECT s.* FROM spaces s JOIN space_members m ON m.space_id=s.id WHERE m.user_id=$1 AND s.creator_id<>$1 ORDER BY s.id;
-- name: ClearSpaceElements :exec
DELETE FROM space_elements WHERE space_id=$1;
-- name: CreatePlacements :exec
INSERT INTO space_elements(id,space_id,element_id,x,y) SELECT unnest(sqlc.arg(ids)::text[]),sqlc.arg(space_id)::text,unnest(sqlc.arg(element_ids)::text[]),unnest(sqlc.arg(xs)::int[]),unnest(sqlc.arg(ys)::int[]);
-- name: ClearSpaceAreas :exec
DELETE FROM space_area_tiles WHERE space_id=$1;
-- name: CreateSpaceAreas :exec
INSERT INTO space_area_tiles(space_id,x,y,area_id) SELECT sqlc.arg(space_id)::text,unnest(sqlc.arg(xs)::int[]),unnest(sqlc.arg(ys)::int[]),unnest(sqlc.arg(area_ids)::text[]);
-- name: AddFocusSeconds :exec
INSERT INTO focus_days(user_id,day,seconds) VALUES($1,$2,$3) ON CONFLICT (user_id,day) DO UPDATE SET seconds=focus_days.seconds+EXCLUDED.seconds;
-- name: ListFocusDays :many
SELECT day, seconds FROM focus_days WHERE user_id=$1 ORDER BY day DESC LIMIT 400;
-- name: FocusTotal :one
SELECT COALESCE(SUM(seconds),0)::bigint FROM focus_days WHERE user_id=$1;
-- name: Usernames :many
SELECT id, username FROM users WHERE id=ANY($1::text[]);
-- name: GetPal :one
SELECT * FROM pals WHERE user_id=$1;
-- name: UpsertPal :one
INSERT INTO pals(user_id,species,name) VALUES($1,$2,$3) ON CONFLICT (user_id) DO UPDATE SET species=EXCLUDED.species, name=EXCLUDED.name RETURNING *;
-- name: AddPalXP :exec
UPDATE pals SET xp=xp+sqlc.arg(points)::bigint WHERE user_id=sqlc.arg(user_id);
-- name: PetPal :exec
UPDATE pals SET petted_at=now() WHERE user_id=$1;
-- name: FeedPal :exec
UPDATE pals SET fed_at=now() WHERE user_id=$1;
-- name: SetSpaceReplay :exec
UPDATE spaces SET replay_enabled=$2 WHERE id=$1;

-- name: ListDesks :many
SELECT * FROM desks WHERE space_id = $1 ORDER BY id;

-- name: CreateDesk :exec
INSERT INTO desks (id, space_id, x, y) VALUES ($1, $2, $3, $4);

-- name: DeleteDesk :exec
DELETE FROM desks WHERE id = $1;

-- name: SaveDesk :exec
UPDATE desks SET updates = $2 WHERE id = $1;
