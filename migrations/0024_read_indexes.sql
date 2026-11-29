create index if not exists vehicle_papers_updated_idx on vehicle_papers (updated_at desc);
create index if not exists captain_rank_score_idx on captain_rank (score desc);
create index if not exists app_faults_created_idx on app_faults (created_at desc);
create index if not exists owner_trash_purge_idx on owner_trash (purge_at);
