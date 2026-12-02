-- Public read URLs are required for Sambungan to fetch outbound WhatsApp media.
-- Only authenticated, active team profiles may upload.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-media', 'chat-media', true, 16777216, array['image/jpeg','image/png','video/mp4'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists chat_media_active_team_upload on storage.objects;
create policy chat_media_active_team_upload
on storage.objects for insert to authenticated
with check (
  bucket_id = 'chat-media'
  and exists (
    select 1 from public.team_profiles p
    where p.user_id = auth.uid() and p.active = true
  )
);
