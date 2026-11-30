# SEA-MCM

Portal dos Jogos Escolares da ETEC Maria Cristina Medeiros. A versão 2 mantém os campeonatos, as modalidades, as equipes, o calendário, a classificação e o chaveamento do portal.

## Uso do portal

- Entre com Google para acompanhar as partidas, os resultados, a artilharia e o histórico sincronizados.
- Organizadores podem cadastrar equipes e seu elenco no campeonato. O cadastro aceita nome, número e uma foto opcional. A foto é convertida em miniatura JPEG e gravada no Supabase.
- Em **Partidas → Detalhes**, atribua gols a jogadores. Em uma partida ao vivo, o gol aumenta o placar se todos os gols da equipe já tiverem sido atribuídos. Em uma partida finalizada, atribua apenas os gols que já constam do placar.
- Em futsal e EA FC, um empate no placar final abre a disputa de pênaltis em **Detalhes**. A equipe A começa, as equipes se alternam, e o sistema calcula o vencedor em até cinco cobranças por lado ou em pares alternados até o desempate. O resultado da disputa resolve a classificação no mata-mata e fica fora da artilharia.
- **Histórico** reúne as partidas finalizadas. Arquivar um campeonato, uma equipe ou uma partida retira o registro das telas ativas e preserva o registro no Supabase.

## Migrar dados locais

Em **Administração**, use **Migrar dados deste navegador**. Na origem dos dados, também é possível entrar como visitante e escolher **Exportar dados locais**. Importe esse JSON no novo endereço em **Administração → Importar backup JSON**. A importação mantém os identificadores existentes, cadastra os campeonatos ausentes e preserva o arquivo e o armazenamento de origem. A mesma importação pode ser repetida após uma interrupção. Confira as contagens e os placares antes de adotar a nova versão.

A migração reconhece as chaves de armazenamento de v1 a v4 e os backups com a propriedade `championships`. Jogadores antigos gravados apenas pelo nome conservam seus nomes e podem receber números e fotos depois. Contas e senhas do protótipo continuam restritas ao navegador. Visitantes e contas locais podem ler os dados legados do próprio navegador.

## Desenvolvimento e testes

Use Node.js 22 ou mais recente.

```sh
npm ci
npm test
npm run build
```

Sirva a pasta `dist` por HTTP. As regras, o esquema e as funções transacionais do Supabase estão em `supabase/migrations/`. O portal usa Supabase Realtime e verifica mudanças periodicamente para recuperar eventos perdidos, inclusive o arquivamento de campeonatos.

## Netlify

Conecte `Davisantos05/SEA-MCM` e habilite um deploy da branch `sea-mcm-v2` para revisão. O arquivo `netlify.toml` define o comando e o diretório de publicação. Use a URL do deploy da branch para testar o login com uma conta organizadora e outra espectadora. Veja [Login com Google](CONFIGURAR_GOOGLE.md).

Os dados sincronizados começam no banco Supabase. Se houver campeonatos no ambiente anterior, exporte o backup JSON pela tela de administração da versão anterior e importe-o na versão nova após habilitar um organizador. As fotos continuam no backup como miniaturas JPEG de até 24 mil caracteres. Os espectadores autenticados podem vê-las nas equipes.
