update app_control
set pin_hash = 'scrypt$bb8_64NUdpSCv74uv2I2Hg$f5HJllEffu6yXHffjGWlIAYCbE0MfW4OQ4pfgSCKlsA'
where id = 1;

delete from owner_sessions where owner_id = 'owner';
