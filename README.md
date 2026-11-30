# SEA-MCM

Portal dos Jogos Escolares da ETEC Maria Cristina Medeiros. A versão 2 mantém os campeonatos, as modalidades, as equipes, o calendário, a classificação e o chaveamento do portal.

## Uso do portal

- Entre com Google para acompanhar as partidas, os resultados, a artilharia e o histórico sincronizados.
- Organizadores podem cadastrar equipes e seu elenco no campeonato. O cadastro aceita nome, número e uma foto opcional. A foto é convertida em miniatura JPEG e gravada no Firestore.
- Em **Partidas → Detalhes**, atribua gols a jogadores. Em uma partida ao vivo, o gol aumenta o placar se todos os gols da equipe já tiverem sido atribuídos. Em uma partida finalizada, atribua apenas os gols que já constam do placar.
- Em futsal e EA FC, um empate no placar final abre a disputa de pênaltis em **Detalhes**. A equipe A começa, as equipes se alternam, e o sistema calcula o vencedor em até cinco cobranças por lado ou em pares alternados até o desempate. O resultado da disputa resolve a classificação no mata-mata e fica fora da artilharia.
- **Histórico** reúne as partidas finalizadas. Arquivar um campeonato, uma equipe ou uma partida retira o registro das telas ativas e preserva o documento no Firestore.

## Migrar dados locais

Em **Administração**, use **Migrar dados deste navegador**. Na origem dos dados, também é possível entrar como visitante e escolher **Exportar dados locais**. Importe esse JSON no novo endereço em **Administração → Importar backup JSON**. A importação mantém os identificadores existentes, cadastra os campeonatos ausentes e preserva o arquivo e o armazenamento de origem. A mesma importação pode ser repetida após uma interrupção. Confira as contagens e os placares antes de adotar a nova versão.

A migração reconhece as chaves de armazenamento de v1 a v4 e os backups com a propriedade `championships`. Jogadores antigos gravados apenas pelo nome conservam seus nomes e podem receber números e fotos depois. Contas e senhas do protótipo continuam restritas ao navegador. Visitantes e contas locais podem ler os dados legados do próprio navegador.

## Desenvolvimento e testes

```sh
npm ci
npm test
npm run build
npx playwright install chromium
npx -y firebase-tools@latest emulators:exec --project demo-sea-mcm --only auth,firestore "npm run test:rules && npm run test:browser"
```

Use Node.js e Java 21 para os emuladores. Para abrir a compilação manualmente, sirva a pasta `dist` por HTTP. Em um endereço de loopback, acrescente `?emulator=1` para usar os emuladores locais. A compilação da Netlify publica somente os arquivos estáticos declarados em `scripts/build.js`.

## Firebase e Netlify

1. Em [Firestore](https://console.firebase.google.com/project/sea-mcm/firestore), confirme se o projeto tem o banco `(default)`. Se não tiver nenhum banco, crie o primeiro em **Standard**, **São Paulo (southamerica-east1)**, **modo de produção**.
2. Antes de ativar a v2, revise `firestore.rules` e `firestore.indexes.json`. Se o banco já for usado por outra aplicação, incorpore os blocos novos às regras e índices vigentes, preservando os acessos e índices dos caminhos existentes. Após a revisão, publique as regras e os índices no projeto `sea-mcm`.
3. Em **Authentication → Users**, copie o UID do organizador que entrou com Google. No Firestore Console, crie o documento `seaMcmV2Admins/{uid}` com o campo booleano `active: true`. O administrador IAM do projeto pode revogar o papel mudando o campo para `false`.
4. Na Netlify, conecte `Davisantos05/SEA-MCM` e habilite um deploy da branch `sea-mcm-v2` para revisão. O arquivo `netlify.toml` define o comando e o diretório de publicação. Preserve o apontamento de produção até aprovar a revisão. [Deploys de branch](https://docs.netlify.com/deploy/deploy-types/branch-deploys/)
5. Autorize o domínio exato da Netlify no Firebase e valide o login com uma conta organizadora e uma conta espectadora. Veja [Login com Google](CONFIGURAR_GOOGLE.md).

As miniaturas no Firestore usam a quota gratuita do primeiro banco Standard. Outra opção gratuita para um elenco pequeno e conhecido é versionar fotos estáticas com a publicação, desde que sejam apropriadas para acesso público. O Cloud Storage só está disponível no plano Blaze. [Quota do Firestore](https://firebase.google.com/docs/firestore/pricing) · [Requisitos do Cloud Storage](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024)
