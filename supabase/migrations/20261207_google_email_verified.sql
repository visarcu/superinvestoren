-- Google-Konten gelten als bestätigt (profiles.email_verified).
--
-- Google prüft die Adresse selbst und meldet das als email_verified in der
-- Identität. Bisher setzte nur der Trigger handle_email_confirmation_change
-- das Kennzeichen, und der greift seit Juni 2025 nie (Supabase bestätigt
-- Konten selbst, ohne Mail). Deshalb standen alle Google-Konten auf
-- "E-Mail nicht verifiziert". Konten mit E-Mail und Passwort bestätigen über
-- Finclues eigene Mail (lib/emailVerification).
--
-- Bedingung: Google-Identität mit email_verified und derselben Adresse wie
-- das Konto. Gilt auch, wenn Google später mit einem E-Mail-Konto verknüpft
-- wird. Der Trigger darf den Login nie aufhalten: Fehler werden geschluckt.
--
-- Am 2026-12-07 in Produktion ausgeführt, Nachtrag: 244 Konten.

create or replace function public.handle_google_identity_verified()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.provider = 'google' and (new.identity_data->>'email_verified') = 'true' then
    update public.profiles p
       set email_verified = true
      from auth.users u
     where u.id = new.user_id
       and p.user_id = new.user_id
       and lower(u.email) = lower(new.identity_data->>'email')
       and p.email_verified is distinct from true;
  end if;
  return new;
exception when others then
  raise warning 'handle_google_identity_verified: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists on_auth_identity_google_verified on auth.identities;
create trigger on_auth_identity_google_verified
  after insert on auth.identities
  for each row execute function public.handle_google_identity_verified();

-- Nachtrag für bestehende Google-Konten
update public.profiles p
   set email_verified = true
  from auth.users u
 where u.id = p.user_id
   and p.email_verified is distinct from true
   and exists (
     select 1 from auth.identities i
      where i.user_id = u.id
        and i.provider = 'google'
        and (i.identity_data->>'email_verified') = 'true'
        and lower(i.identity_data->>'email') = lower(u.email)
   );
