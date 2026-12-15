UPDATE club.events SET domains=ARRAY['example.test']
WHERE slug='sample-event' AND state='draft' AND cardinality(domains)=0;
