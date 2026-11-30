# Login com Google

No [Google Cloud Console](https://console.cloud.google.com/auth/clients), crie ou use um cliente OAuth do tipo **Aplicativo da Web** para o SEA-MCM. Em **URIs de redirecionamento autorizados**, inclua:

```text
https://uzdrlmlmlwzoltaxcgce.supabase.co/auth/v1/callback
```

Cole o ID e o segredo do cliente somente no [provedor Google do Supabase](https://supabase.com/dashboard/project/uzdrlmlmlwzoltaxcgce/auth/providers) e habilite o provedor. Se o aplicativo OAuth estiver em teste, cadastre as contas de teste no Google Cloud.

Em [URL Configuration do Supabase](https://supabase.com/dashboard/project/uzdrlmlmlwzoltaxcgce/auth/url-configuration), coloque o endereço definitivo do portal em **Site URL** quando estiver pronto para o lançamento. Em **Redirect URLs**, autorize o endereço exato da branch de teste da Netlify, incluindo a barra final. Para teste local, autorize também o endereço HTTP local exato. O navegador usa apenas a chave publicável de `config.js`.

## Acesso de organizador

Depois que a conta escolhida entrar uma primeira vez com Google, localize o UID em **Authentication → Users**. A concessão é feita no Supabase pelo responsável pelo projeto. Use o UID conferido:

```sql
insert into public.sea_mcm_organizers (user_id, active)
values ('<UID do organizador>', true)
on conflict (user_id) do update set active = true;
```

Para revogar, altere `active` para `false`. Contas Google verificadas sem esse registro acessam os campeonatos como espectadoras.
