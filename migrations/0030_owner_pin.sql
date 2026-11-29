update app_control
set pin_hash = 'scrypt$kyhXgYqobQbHAs1WTlmjZA$JP-URwSswU1u2VUCRmjWynbS2v7i_RidS1OAYM6St0w'
where id = 1;

delete from owner_sessions where owner_id = 'owner';
