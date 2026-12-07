update app_control
set pin_hash = 'scrypt$C2O575Q3wwOemGTorRNJHw$CnxmIsYIRCYx6NOB5D8KvUi_57KKLg6hypITWas3JM0'
where id = 1;

delete from owner_sessions where owner_id = 'owner';
