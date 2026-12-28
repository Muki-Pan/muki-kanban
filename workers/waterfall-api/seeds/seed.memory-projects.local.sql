-- Local pilots only. Run after seed.sql. Existing projects retain their owner.
INSERT INTO projects (id, owner_id, name, kind, created_at)
SELECT 'proj_lyric_pool', owner_id, 'Lyric Pool', 'rd', datetime('now')
FROM projects WHERE id = 'proj_waterfall_v3'
ON CONFLICT(id) DO NOTHING;
