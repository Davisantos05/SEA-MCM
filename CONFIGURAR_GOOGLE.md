# Login com Google

O arquivo `config.js` já contém a configuração Web do projeto Firebase `sea-mcm`. Preserve esses identificadores e as configurações de autenticação já cadastradas. Chaves privadas, JSON de contas de serviço e senhas ficam fora do repositório.

1. Abra [Provedores de login](https://console.firebase.google.com/project/sea-mcm/authentication/providers) e confirme que **Google** está ativo.
2. Em [Configurações da autenticação](https://console.firebase.google.com/project/sea-mcm/authentication/settings), adicione o domínio exato da Netlify em **Authorized domains**, sem protocolo ou porta. Para testes no computador, autorize também o host usado pelo servidor local, como `localhost` ou `127.0.0.1`.
3. No endereço publicado, selecione **Continuar com o Google**. O portal usa a sessão do Firebase e exibe o papel de organizador quando o UID tem `active: true` na coleção `seaMcmV2Admins`.

Para abrir o site localmente, execute `INICIAR_SERVIDOR_LOCAL.bat` ou use outro servidor HTTP local. O login Google requer HTTP em loopback ou HTTPS no endereço publicado.

Se o Firebase retornar `auth/unauthorized-domain`, confira os domínios autorizados. Se retornar `auth/operation-not-allowed`, confira o provedor Google. Se retornar `auth/popup-blocked`, libere a janela de login e tente novamente.
