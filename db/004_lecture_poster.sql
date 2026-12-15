-- Fictional draft for fresh installations only.
UPDATE club.events SET title_ar='ورشة تجريبية',title_en='Sample workshop'
WHERE slug='sample-event' AND state='draft' AND coalesce(title_en,'')='';
