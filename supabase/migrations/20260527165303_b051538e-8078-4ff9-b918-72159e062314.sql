DELETE FROM public.daily_reviews a
USING public.daily_reviews b
WHERE a.user_id = b.user_id
  AND a.date = b.date
  AND (a.updated_at < b.updated_at OR (a.updated_at = b.updated_at AND a.id < b.id));

ALTER TABLE public.daily_reviews ADD CONSTRAINT daily_reviews_user_date_unique UNIQUE (user_id, date);