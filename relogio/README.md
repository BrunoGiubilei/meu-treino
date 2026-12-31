# Meu Treino — Companion para relógio

App companion para o **Amazfit Bip 5 Unity** (Zepp OS 3.0, tela quadrada 320×380), parte do plano revisado do Meu Treino.

O relógio faz apenas **execução do treino e descanso**. A ficha e a última carga são somente leitura, vindas do PWA pela nuvem. O relógio envia apenas sessões concluídas e nunca recebe o token da API.

## Estado atual (versão 0.4.3)

A base técnica da **Entrega 1** (validada na `0.1.2`) continua disponível em **Diagnóstico**. A `0.2.0` adicionou o fluxo real do companion, a `0.2.1` corrigiu o envio do `GET_SNAPSHOT`/logs e a `0.2.2` adicionou a tela **Logs recentes**. A `0.3.0` reestruturou a interface para uso na academia, a `0.3.1` refinou o layout (margens seguras, casinha no menu) a `0.4.0` adicionou alertas em tela cheia para status/progresso/decisões e a ação **Finalizar** no menu do treino, a `0.4.1` adicionou timeout explícito de 20 s no `fetch` do Side Service e a `0.4.2` melhorou o registro dos erros de rede com o detalhe do erro (`name`, `code`, `message`) nos logs do Side Service. A `0.4.2` foi validada no Bip 5 Unity em instalação limpa. A `0.4.3` atualiza o ícone do relógio para a nova arte circular (badge redondo com halter e check).

- **Sincronizar**: o Side Service lê `GET /state` e devolve ao relógio um snapshot somente leitura; a mesma ação envia sessões pendentes. A ficha é editada somente no PWA; o relógio apenas consome o snapshot.
- **Escolher treino**: lista os treinos das fichas em botões grandes (até 3 por página) e mostra quantos exercícios cada um tem.
- **Executar treino**: um exercício por vez, com carga e repetições (ou tempo, para exercícios em segundos) em cards grandes que abrem uma tela de ajuste com botões enormes; a ação principal é contextual (`Série N feita`, `Próximo exercício`, `Finalizar treino`).
- **Navegação mínima**: exercício anterior, pular/incluir, **Finalizar** e voltar ao início ficam no menu (ícone de casinha) do treino. Pular avança imediatamente para o próximo; Finalizar pede confirmação e depois oferece sincronizar a sessão.
- **Descanso**: após “Série feita”, abre um descanso de 60 s com presets **30s / 60s / 90s**, contagem regressiva grande e alarme persistente (`@zos/alarm`) para avisar com vibração mesmo com a tela apagada.
- **Concluir e salvar**: monta a sessão no formato do PWA, guarda na fila local de pendentes e pergunta se deseja sincronizar agora (**Cancelar** mantém a sessão na fila). A fila fica salva no relógio se não houver rede/token e pode ser reenviada manualmente em **Mais → Sincronizar**.
- **Sessões pendentes**: envio individual, na ordem da fila, com idempotência por `d` e retry automático em `409`.
- **Retomada**: treino em andamento e descanso em curso ficam salvos no `localStorage` e são retomados ao reabrir o app.
- **Alertas em tela cheia**: mensagens de status, progresso e resultado (sincronização, descarte, descanso terminado, treino salvo) aparecem em uma tela de alerta e somem após alguns segundos conforme o tamanho do texto; quando exigem decisão, permanecem até tocar em **Cancelar** ou **OK**.
- **Sincronização manual da ficha**: abrir o app não baixa nem sobrescreve a ficha automaticamente; use **Sincronizar** em **Mais** (ou **Baixar ficha** na primeira vez).

## Arquitetura

```text
Relógio (Device App)  <--BLE-->  Celular (Side Service / app Zepp)  <--HTTPS-->  Worker/D1
```

- O Device App nunca acessa a internet diretamente.
- O token fica no celular, salvo pelo `settingsStorage` da página de configurações do companion, e é lido pelo Side Service.
- O Side Service usa o mesmo contrato do PWA: `GET /state` e `PUT /state` com `Authorization: Bearer <token>` e `baseRev`.
- O estado `cur` do PWA não é compartilhado; o relógio mantém seu próprio treino em andamento localmente.
- Conflitos de estado entre aparelhos são resolvidos manualmente no PWA (tela de conflito); o relógio apenas aplica a sessão sobre a revisão mais recente e repete em `409`.

### Snapshot do relógio

Formato salvo em `comp_snapshot`:

```js
{
  rev,            // revisão da nuvem de onde veio
  syncAt,         // horário (ms) em que foi baixado
  plan: {         // somente campos de execução; sem d, t ou alternativas
    [treinoId]: [{ id, n, s, r, u }]
  },
  treinos: {      // somente nome e cor; sem descrição
    [treinoId]: { nome, cor }
  },
  fichas: [{ id, nome, treinos: [treinoId...] }],
  last: {         // somente exercícios presentes no plan; { kg, s, r, up }
    [nomeExercicio]: { kg, s, r, up }
  }
}
```

Não entram no snapshot: `hist`, `cur`, descrições, dicas ou alternativas.

### Envio de sessão

Formato exato do PWA:

```js
{
  d,              // Date.now() no momento de concluir (chave de idempotência)
  w, wn,          // id e nome do treino no momento
  m,              // duração mínima de 1 min
  it: [{ n, kg, s, r, u }],
  cm: '',
  ck: ''
}
```

Fluxo no Side Service para cada sessão pendente:

1. `GET /state` com Bearer token (erro claro se 404/401/403/rede).
2. Se já existir item em `hist` com o mesmo `d`, considera já sincronizada (não altera `last` nem duplica).
3. Caso contrário, atualiza `last[nome]` com `{ kg, s, r, up }` usando as regras do PWA (`up` = topo da faixa atingido, carga > 0 e exercício não medido em segundos; busca também pelo nome de alternativa), insere a sessão no início de `hist` e limita `hist` a 200.
4. `PUT /state` com `baseRev`; em `409`, relê o estado e repete a fusão (até 3 tentativas).
5. O relógio remove da fila local somente a sessão confirmada como sincronizada; falhas mantêm a pendência.

## Estrutura

```text
relogio/
├── app.js                         # entrada do Device App e MessageBuilder
├── app.json                       # alvo Bip 5 Unity (deviceSource 8782081/8782088)
├── app-side/index.js              # Side Service (PING, CHECK_CLOUD, GET_SNAPSHOT, SYNC_SESSION)
├── page/index.js                  # telas do relógio: treino, descanso, resumo, início e diagnóstico
├── setting/index.js               # configuração de URL da API e token no app Zepp
├── shared/config.js               # constantes compartilhadas
├── shared/model.js                # snapshot, normalização de sessão e fusão idempotente
├── shared/cloud-sync.js           # cliente HTTP do Worker (GET/PUT, snapshot e retry 409)
├── shared/message.js              # MessageBuilder do dispositivo (BLE)
├── shared/message-side.js         # MessageBuilder do Side Service (peerSocket)
├── shared/data.js                 # conversão JSON/Buffer
├── shared/defer.js                # Deferred/timeout
├── shared/event.js                # EventBus do Side Service
└── assets/320x380-amazfit-bip-5-unity/icon.png
```

## Requisitos

- Node.js LTS (instalado em `~/.local/share/node/lts`, com symlinks em `~/.local/bin`).
- Zeus CLI: `@zeppos/zeus-cli` (instalado globalmente em `~/.local/bin/zeus`).
- Conta Zepp Health logada no Zeus (`zeus login`).
- Amazfit Bip 5 Unity pareado no app Zepp com **Modo Desenvolvedor** habilitado.

## Instalar dependências e compilar

```sh
cd relogio
npm install
zeus build -t "Amazfit Bip 5 Unity"
```

O pacote `.zab` é gerado em `relogio/dist/`.

A comunicação usa o `MessageBuilder` do template oficial (`shared/message.js` no relógio e `shared/message-side.js` no Side Service), baseado em `@zos/ble` ↔ `messaging.peerSocket`. O `@zeppos/zml` foi removido do projeto: as versões `0.0.50` e `0.0.43` dependem de `hmApp.onMessage`/`postMessage` na página, métodos ausentes no runtime do Bip 5 Unity, o que causava `"not a function"` no BLE/Nuvem. Também não há mais `postinstall` nem patch de `class field`.

## Instalar no relógio (preview)

```sh
cd relogio
zeus preview -t "Amazfit Bip 5 Unity"
```

O comando gera um QR code no terminal (válido por 7 dias). No celular, abra o app Zepp em **Perfil → Dispositivo → Modo Desenvolvedor** e escaneie o QR para instalar o preview no relógio.

Se o preview pela nuvem falhar, use o modo local (o celular e o computador precisam estar na mesma rede Wi-Fi):

```sh
zeus preview --local -t "Amazfit Bip 5 Unity"
# opcional: informar o IP da máquina na rede
zeus preview --local --host 192.168.0.10 -t "Amazfit Bip 5 Unity"
```

No modo local o QR fica disponível enquanto o comando estiver rodando.

## Configurar token e URL da API

Depois de instalar o preview:

1. No app Zepp, abra o companion **Meu Treino → Configurações** (ícone de engrenagem do app).
2. Confira a **URL da API** (padrão: `https://api.bruno-treino.workers.dev`).
3. Cole o **Token (Bearer)** usado no PWA e saia da tela; o valor é salvo automaticamente.
4. No PWA, garanta que o estado já foi sincronizado com a nuvem pelo menos uma vez (é de lá que o relógio baixa a ficha).
5. Abra o app no relógio e toque em **Baixar ficha da nuvem**.

O token nunca é exibido no relógio nem incluído nas respostas do Side Service.

## Telas e fluxo no relógio

### Início

Mostra a revisão/horário da ficha baixada, a quantidade de sessões pendentes e o treino em andamento (nome completo). Mensagens de sincronização agora aparecem como alertas em tela cheia. Tem apenas:

- um botão grande e contextual: **Continuar treino**, **Iniciar treino** ou **Baixar ficha** (quando ainda não há ficha);
- o menu (ícone de casinha) no canto superior direito, que abre **Mais** com **Sincronizar**, **Diagnóstico**, **Descartar treino** (se houver treino ativo) e **Voltar**.

### Escolha do treino

Lista os treinos das fichas em botões grandes, até 3 por página, mostrando nome e quantidade de exercícios. A navegação entre páginas usa os botões inferiores **Voltar** e **Próxima/Início**.

### Treino em andamento

- Cabeçalho com o nome completo do treino (até 2 linhas, sem corte), posição `Exercício n/total` e menu (ícone de casinha).
- Nome do exercício, meta e última carga/séries.
- Dois cards grandes e tocáveis: **Carga** e **Reps** (ou um card único de **Tempo** para exercícios em segundos). Tocar abre a tela de ajuste com botões gigantes `-`/`+` e **Pronto**, atualizando o valor em tempo real.
- Contador de séries e botão principal grande e contextual:
  - **Série N feita** → marca a série e inicia o descanso de 60 s;
  - após a última série: **Próximo exercício** ou **Finalizar treino**;
  - exercício pulado: **Incluir exercício**.
- Menu (ícone de casinha) do treino: **Exercício anterior** (quando existe), **Pular/Incluir exercício**, **Finalizar** (com confirmação e opção de sincronizar), além de **Início** e **Fechar** na linha inferior.

O estado é salvo a cada alteração em `comp_active` e o app reabre no mesmo exercício.

### Descanso

Contagem regressiva grande, presets apenas **30s / 60s / 90s** e **Pular descanso** em botão largo. O fim do descanso agenda `@zos/alarm` (`url: 'page/index'`, `param: 'rest_end'`); ao disparar com a tela apagada, o app reabre no treino, vibra por até ~1,5 s e mostra o alerta “Descanso terminou”. O estado fica em `comp_rest`.

### Resumo e conclusão

Mostra nome do treino, exercícios incluídos/pulados, duração e quantidade de pendentes. **Salvar e concluir** monta a sessão, guarda em `comp_pending`, limpa `comp_active` e abre o alerta de decisão **Sincronizar agora?** (OK envia; Cancelar mantém pendente). A mesma conclusão pode ser acionada pelo **Finalizar** no menu do treino. **Voltar ao treino** retorna à execução. Descartar treino fica somente no menu **Mais** da home, com confirmação em alerta.

### Diagnóstico (Entrega 1)

Acessível por **Mais → Diagnóstico**. Continua com **Vibrar**, **Timer 10s (tela apaga)**, **Storage (persistencia)**, **BLE / Side Service** e **Nuvem (Worker)**, além de **Logs recentes** (últimas linhas `[meu-treino]` da sessão atual) e **Voltar**.

## Roteiro de validação gradual no relógio (0.4.2)

Testar um passo por vez, relatando o resultado antes de avançar:

1. **Abrir e baixar/sincronizar ficha** — no PWA, confirme que a nuvem está sincronizada. No relógio, se não houver ficha, toque em **Baixar ficha**; com ficha existente, use **casinha → Sincronizar**. Esperado: alerta de progresso e depois alerta de ficha atualizada (some sozinho) e início mostrando a revisão; abrir o app não sincroniza a ficha automaticamente.
2. **Menu Mais** — toque na casinha e confira **Sincronizar**, **Diagnóstico** e **Voltar** com botões grandes; com treino ativo deve aparecer **Descartar treino**.
3. **Escolher treino** — toque em **Iniciar treino**. Esperado: lista com até 3 botões grandes; tocar em um abre o primeiro exercício.
4. **Nome do treino** — confira se o cabeçalho mostra o nome completo (até 2 linhas), sem corte, e se o menu (ícone de casinha) fica acessível no canto.
5. **Ajuste de carga/reps** — toque no card **Carga**; esperado: tela com valor grande e botões `-`/`+` enormes. Ajuste, toque em **Pronto** e confira o valor atualizado no card. Repita em **Reps** ou **Tempo**.
6. **Série e descanso** — toque em **Série N feita**. Esperado: contador sobe e abre o descanso de 60 s com presets **30s / 60s / 90s** e **Pular descanso**.
7. **Descanso com tela apagada** — faça outra série e deixe a tela apagar. Esperado: ao fim do tempo, o relógio vibra, reabre no treino e mostra o alerta `Descanso terminou`, que some após alguns segundos.
8. **Navegação mínima** — use a casinha no treino para **Exercício anterior**, **Pular exercício** (deve avançar na hora), **Finalizar** e **Fechar/Início**; em exercício pulado, o botão principal deve virar **Incluir exercício**.
9. **Concluir** — após a última série, o botão principal vira **Próximo exercício** e, no último, **Finalizar treino**. Escolha **Salvar e concluir** no resumo ou **Finalizar** no menu do treino e confirme. Esperado: alerta de decisão **Sincronizar agora?** com **Cancelar**/ **OK**.
10. **Envio da sessão** — ao tocar em **OK** no alerta de sincronizar: alertas de progresso e resultado; depois, no início, `Pendentes: 0`. Se tocar em **Cancelar** ou se não houver rede/token, a sessão permanece pendente em `comp_pending` e pode ser reenviada em **casinha → Sincronizar**.
11. **Descartar treino** — com treino em andamento, abra **casinha → Descartar treino** e confira o alerta de decisão **Cancelar**/ **OK**.
12. **Conferir no PWA** — sincronize o PWA e confirme o treino novo no histórico e a última carga atualizada.

### Detalhes dos testes da Entrega 1

- **Timer**: o botão agenda `@zos/alarm` para 10 s (`url: 'page/index'`, `param: 'diag_timer'`, `store: true`, `repeat_type: REPEAT_ONCE`) e reduz o tempo de luz da tela para 3 s (`setPageBrightTime`). O `url` precisa ser o caminho do módulo sem `.js` (como em `app.json`); com `.js` o alarme não dispara. O app e a página chamam `setWakeUpRelaunch({ relaunch: true })` e a vibração é limitada por um `setTimeout` que chama `Vibrator.stop()`. O resultado é calculado pela diferença de `Date.now()` entre o armamento e o disparo e fica salvo em `diag_timer_last_msg`.
- **Storage**: testa uma única chave em etapas de 1, 2, 4, 8, 16 e 32 KB, com pausa de ~100 ms entre elas e remoção da chave a cada etapa. O contador `diag_launch_count` fica salvo entre execuções. O teste antigo (até 256 KB em loop síncrono) foi removido porque travava o QuickJS e reiniciava o relógio.
- **BLE**: o Device App envia `PING` pelo `MessageBuilder` (`@zos/ble`) e o Side Service responde via `messaging.peerSocket` com `echo`, `hasToken`, `tokenLength` e `apiUrl`; o relógio calcula o RTT.
- **Logs**: todas as mensagens usam o prefixo `[meu-treino][app]`, `[meu-treino][page]` ou `[meu-treino][side]` e aparecem nos logs do companion no app Zepp. Erros incluem `name`, `code`, `message` e `stack` quando existirem. O token nunca é impresso; apenas `hasToken`/`tokenLength`.
- **Nuvem**: o Side Service lê a URL e o token do `settingsStorage` e faz `GET <apiUrl>/state` com `Authorization: Bearer <token>`. Para o snapshot e o envio de sessões, os logs mostram apenas resumos (`rev`, contagem de itens, tamanho em bytes, `d`, `attempts`, status e erro).

## Solução de problemas

- **Tela presa em `Baixando ficha da nuvem...`**: corrigido na `0.2.1`. A requisição `GET_SNAPSHOT` agora é registrada e enviada antes de atualizar a tela; os logs são montados em uma única linha sem `spread` e não podem interromper o fluxo; o timeout do pedido cobre também a espera pelo handshake BLE e há um timeout externo no Device App. Se persistir, confira os logs do companion e use **casinha → Diagnóstico → BLE / Side Service**.
- **Logs do companion não aparecem**: os logs do Device App (`[meu-treino][page]`), do app (`[meu-treino][app]`) e do Side Service (`[meu-treino][side]`) saem em uma linha única por `console.log`/`console.error`; a partir da `0.2.1`, falhas ao logar são ignoradas sem travar o app. No relógio, use **casinha → Diagnóstico → Logs recentes** para ver as últimas linhas da sessão; no app Zepp, os logs ficam na área de desenvolvedor do companion.
- **Nuvem vazia (404) ao baixar ficha**: o Worker ainda não tem estado salvo para esse token. Abra o PWA com o mesmo token e deixe a sincronização concluir; depois toque em **Sincronizar**.
- **Falha ao enviar sessão**: a sessão continua na fila local. Confira no app Zepp se o token está salvo, se a URL está correta e se a nuvem tem estado (o envio não cria estado do zero). No PWA, resolva qualquer conflito pendente e sincronize; depois use **Mais → Sincronizar**.
- **`Rede: Invalid Request` após atualizar o preview**: em teste, instalar um preview por cima de outro deixou resíduo e provocou esse erro de rede. Desinstale o app anterior no relógio antes de instalar o novo preview; a `0.4.1` foi validada com instalação limpa. A partir da `0.4.2`, os erros de rede também registram nos logs `[meu-treino][side]` o campo `detail` (`name`, `code`, `message`), além do texto exibido no relógio.
- **Ajustes não aparecem no histórico do PWA**: o relógio envia apenas sessões concluídas; treinos em andamento (`comp_active`) e descartados não vão para a nuvem nem mexem em `cur`.
- **BLE/Nuvem mostram `not a function`**: reinstale o preview da versão `0.1.1` ou mais recente. As versões anteriores usavam `@zeppos/zml`, que chama `hmApp.onMessage`/`postMessage`, ausentes no Zepp OS 3.0 do Bip 5 Unity. O projeto agora usa o `MessageBuilder` oficial via `@zos/ble`.
- **Timer não dispara**: confirme a versão `0.1.2` ou mais recente no app. A `0.1.1` usava `url: 'page/index.js'`, que não dispara; o correto é `url: 'page/index'`, sem extensão.
- **Descanso não vibra com a tela apagada**: confirme a permissão `device:os.alarm` e a versão `0.2.0`; o alarme usa o mesmo mecanismo validado no timer. O estado do descanso fica em `comp_rest` e não é apagado ao fechar a página, para o alarme conseguir reabrir o app.
- **Erro de BLE no log**: procure `[meu-treino][app]`, `[meu-treino][page]` e `[meu-treino][side]` nos logs do companion no app Zepp. As linhas incluem o método chamado, o tempo de resposta e detalhes do erro (`name`, `code`, `message`, `stack`).
- **`zeus preview` pede login**: rode `zeus login` em um terminal com navegador; o navegador abre a página da Zepp Health e, após o login, o token é salvo em `~/.zepp/.zeus`.
- **Preview não instala**: confirme o Modo Desenvolvedor no app Zepp e se o relógio está conectado ao celular; no modo `--local`, confirme que celular e computador estão na mesma rede e que o firewall permite a porta HTTP local.
- **Dispositivo não aparece**: confirme `zeus status` e `~/.zepp/.zeus_devices`; o app foi configurado para `KunlunW`/`KunlunWA` (deviceSource `8782081`/`8782088`).
- **403 na nuvem**: o Worker rejeita qualquer requisição com `Origin` fora de `ALLOWED_ORIGINS`. O Side Service normalmente não envia `Origin`; se o ambiente Zepp enviar, será preciso ajustar o Worker.
- **Build sem scripts de instalação**: se `sharp`/`esbuild` reclamarem, verifique `npm config get allow-scripts` e reinstale as dependências.

## Resultados da validação no relógio (2026-12-30, versão 0.4.2)

- **Entrega 2 (0.2.0 a 0.4.2)**: validada no Bip 5 Unity em instalação limpa (desinstalando a versão anterior antes de instalar o preview). Foram confirmados o fluxo de sincronização da ficha, execução do treino, descanso com alarme, alertas em tela cheia, ação **Finalizar** no menu do treino, fila local e envio de sessões.
- **Sync da ficha**: o timeout explícito de 20 s no `fetch` do Side Service (`0.4.1`) e o registro de `detail` nos erros de rede (`0.4.2`) funcionaram no dispositivo.
- **Atualização de preview**: instalar um preview por cima de outro deixou resíduo e provocou `Rede: Invalid Request`; o fluxo correto é desinstalar a versão anterior antes de instalar o preview novo.

### Resultados da validação da Entrega 1 (2026-12-30, versão 0.1.2)

- **Abertura**: app abre com título, hora, contador de aberturas e os cinco botões.
- **Vibrar**: vibração curta, com parada automática.
- **Storage**: 1, 2, 4, 8, 16 e 32 KB gravados e lidos com sucesso; chave de teste removida ao final (`failedAt=0`). O teste levou ~23 s no relógio, sem travamento nem reboot.
- **Timer 10s**: alarme disparou após ~10 s, vibrou duas vezes e parou sozinho; com a tela apagada, ao acordar o relógio o app continuou aberto mostrando `Timer 10s disparou apos Xs (tela apagada).`.
- **BLE / Side Service**: `PING` respondeu via `MessageBuilder` (`BLE ok`), com `hasToken=false` antes de configurar o token.
- **Nuvem (Worker)**: após salvar o token no app Zepp, `GET /state` respondeu `404` com token válido e estado ainda inexistente.

Problemas encontrados e corrigidos durante a validação:

- `@zeppos/zml` (`0.0.50` e `0.0.43`) usava `hmApp.onMessage`/`postMessage`, ausente no runtime; substituído pelo `MessageBuilder` oficial (`@zos/ble` + `messaging.peerSocket`).
- O teste de storage de até 256 KB em loop síncrono travava o QuickJS; substituído por etapas assíncronas de até 32 KB.
- `@zos/alarm` com `url: 'page/index.js'` não disparava; o caminho correto é `page/index`, sem extensão.
- A vibração do timer precisava de `stop()` explícito e o app/página chamam `setWakeUpRelaunch({ relaunch: true })`.

## Limitações desta entrega

- O relógio não edita ficha, alternativas, descrições, cardio (`cm`/`ck`) nem o treino em andamento do PWA; ele executa o treino escolhido e envia apenas sessões concluídas.
- A camada de mensagens usa o `MessageBuilder` oficial (`shared/message*.js`) e o Side Service chama `fetch` diretamente; não há backend novo nesta entrega.
- O `appId` `20991` é provisório e usado apenas para previews de desenvolvimento; não há plano de publicação na loja Zepp.
