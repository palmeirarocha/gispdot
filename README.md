# GISP Dot

Aplicação web para gestão de jornadas, colaboradores e marcações de ponto. A interface usa Vite/TypeScript; autenticação, banco e isolamento multiempresa usam Supabase.

## Rodar localmente

1. Instale Node.js 20.19+ ou 22.12+.
2. Crie um projeto Supabase e copie `.env.example` para `.env`.
3. Configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` com a URL do projeto e a chave publicável (anon).
4. Entre no CLI, vincule o projeto hospedado e aplique as migrações nele:

```sh
npm ci
npx supabase login
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase db push --remote
npm run dev
```

Use `--remote` para aplicar as migrações ao projeto Supabase vinculado. Sem essa opção, `db push` tenta conectar ao banco local em `127.0.0.1:54322` e pode exigir o Docker/Supabase local. Se o CLI solicitar, informe a senha do banco do projeto (não a senha da conta nem o access token).

Abra o endereço local mostrado pelo Vite. Nunca use uma chave `service_role` ou `sb_secret_*` em variáveis `VITE_*` ou no navegador.

As rotas das páginas incluem `/entrar`, `/cadastro`, `/recuperar-senha`, `/redefinir-senha`, `/painel`, `/administracao-global`, `/colaboradores`, `/jornadas`, `/relatorios`, `/espelho-de-ponto`, `/ponto-whatsapp`, `/perfil` e `/criar-empresa`. Todo usuário autenticado começa no dashboard em `/painel`; administradores e superadmins que também têm vínculo com uma empresa veem ali o painel correspondente. A administração exclusiva de superadmin, incluindo configurações globais e gestão de empresas, fica em `/administracao-global`. Um superadmin sem vínculo com empresa vê o dashboard comum com acesso à administração global. Ao sair do contexto de uma empresa, o superadmin retorna a `/painel`. `/admin-global` e `/platform` redirecionam para `/administracao-global`; `/painel-empresa` permanece como rota antiga e redireciona para o painel. A ficha de um colaborador usa `/colaboradores/<id>`. Rotas antigas em inglês (como `/login`, `/dashboard` e `/employees`) também continuam aceitas. As rotas suportam acesso direto e atualização do navegador.

## Configuração do Supabase

- Habilite autenticação por e-mail e permita os URLs de redirecionamento locais e publicados, incluindo `/painel` e `/redefinir-senha`. Mantenha também `/dashboard` e `/reset-password` permitidos enquanto houver links antigos enviados (ou use uma regra como `https://SEU_DOMINIO/**`).
- A primeira conta cria a empresa e recebe o perfil de administradora.
- Para colocar os e-mails em português, abra **Authentication → Email Templates** no Dashboard e atualize:
  - **Invite user**: assunto `Convite para o GISP Dot`; conteúdo de `supabase/templates/invite.html`.
  - **Confirm signup**: assunto `Confirme seu e-mail — GISP Dot`; conteúdo de `supabase/templates/confirmation.html`.
  - **Magic link or OTP**: assunto `Acesse o GISP Dot`; conteúdo de `supabase/templates/magic_link.html`.
  - **Change email address**: assunto `Confirme seu novo e-mail — GISP Dot`; conteúdo de `supabase/templates/email_change.html`.
  - **Reset password**: assunto `Redefina sua senha — GISP Dot`; conteúdo de `supabase/templates/recovery.html`.
  - **Reauthentication**: assunto `Confirme sua identidade — GISP Dot`; conteúdo de `supabase/templates/reauthentication.html`.
  - Copie o HTML completo de cada arquivo para o campo de conteúdo do respectivo template e salve. Mantenha os placeholders do Supabase: `{{ .ConfirmationURL }}` para links e `{{ .Token }}` para o código de reautenticação.
- Configure SMTP próprio em **Project Settings → Authentication → SMTP Settings** para enviar convites de forma confiável. O servidor de e-mail padrão do Supabase tem limite muito baixo (2 e-mails por hora) e é voltado a testes.
- Publique a Edge Function que envia convites:

```sh
npx supabase functions deploy invite-member
npx supabase secrets set GISP_DOT_APP_URL=https://SEU_DOMINIO
```

A função verifica o JWT e a função administrativa na empresa antes de usar a chave privilegiada, que permanece apenas no ambiente Supabase.
Se o site também for acessado por outro domínio (por exemplo, o `pages.dev` e um domínio próprio), adicione os demais domínios HTTPS em `GISP_DOT_ALLOWED_ORIGINS`, separados por vírgula.

Se o convite falhar, a interface agora mostra o motivo informado pela função. Confira **Edge Functions → Logs** no Supabase e confirme:

- A função `invite-member` está implantada no mesmo projeto das variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
- O secret `GISP_DOT_APP_URL` aponta para a URL principal exata do site publicado, por exemplo `https://dot.gisp.com.br`.
- O URL do site está na lista **Authentication → URL Configuration → Redirect URLs**.
- SMTP está verificado e envia para o endereço de destino. Sem SMTP próprio, o limite do provedor padrão pode bloquear o convite.
- A conta que envia o convite tem perfil de administradora ativa da empresa.

Um e-mail de colaborador que já tenha conta confirmada no Supabase é associado diretamente à empresa, sem enviar um segundo convite; a pessoa entra com a conta que já possui. Se já houver vínculo ou convite pendente para o e-mail, a interface informa isso.

A migração `20261130180000_restrict_member_updates.sql` restringe alterações feitas pelo navegador ao campo de jornada do colaborador; mudanças de perfil/permissão não podem ser feitas pela API pública.

### Fotos de crachá

A migração `20261130190000_add_badge_photos.sql` adiciona o envio e a remoção de fotos de crachá. Aplique-a junto com as demais migrações usando `npx supabase db push --remote`. O bucket `employee-badge-photos` é privado; as imagens aceitam JPG, PNG ou WEBP até 5 MB e são exibidas por URLs temporárias assinadas. Cada pessoa pode gerenciar a própria foto, e administradores ativos podem gerenciar fotos da equipe na página de colaboradores.

As políticas do Storage limitam leitura, envio e remoção à própria pessoa ou a administradores ativos da mesma empresa. As fotos são dados pessoais: conceda acesso administrativo somente a quem precisa e observe as regras de privacidade e retenção da empresa.

### Selfie opcional na batida

A migração `20261203164500_add_optional_punch_selfies.sql` adiciona o controle administrativo e o bucket privado de selfies. Após aplicar todas as migrações e publicar a aplicação, um administrador pode ativar **Selfie experimental na batida** na página **Colaboradores**. A captura aparece apenas para marcações feitas pela web; a pessoa pode negar a câmera, tirar outra foto ou continuar sem selfie, e marcações via WhatsApp não são afetadas. As imagens JPG são limitadas a 3 MB, não passam por reconhecimento facial e usam links temporários; o acesso é limitado ao colaborador e à administração ativa da empresa.

Para remover os arquivos automaticamente após 90 dias, publique a função e configure o agendamento:

```sh
npx supabase functions deploy cleanup-punch-selfies
```

No Supabase Dashboard, crie no **Vault** os segredos `project_url` (URL HTTPS do projeto Supabase) e `service_role_key` (chave JWT `service_role` do mesmo projeto). A migração agenda a limpeza diária às 04:00 UTC e só chama a função quando ambos os segredos existem. Não use nem exponha essa chave em código, variáveis `VITE_*`, Cloudflare Pages ou logs. Aplique a migração no projeto remoto antes de ativar a opção: `npx supabase db push --remote`. Desativar a captura impede novas selfies, mas não apaga as imagens já registradas.

Selfies são dados pessoais. Informe a finalidade e a base legal aplicável no aviso de privacidade, limite o acesso administrativo e valide a retenção com o responsável de RH/privacidade antes de usar em produção.

### Ficha cadastral e admissional

A migração `20261130190600_add_employee_admission_profiles.sql` cria a ficha pessoal, de contato, endereço, documentos e vínculo trabalhista. Depois de aceitar o convite e entrar, o colaborador pode preencher e atualizar os próprios dados em **Meu perfil**; administradores podem abrir e corrigir a ficha de cada pessoa pela página **Colaboradores**.

Administradores também podem corrigir o nome completo diretamente na ficha do colaborador. A alteração atualiza o nome usado nas telas da empresa; o e-mail de acesso e a identidade da conta permanecem inalterados. A permissão é validada por RPC no banco e requer a migração `20261202232600_allow_admin_to_update_member_name.sql`.

Remuneração e dados de pagamento ficam em uma tabela separada. O colaborador pode consultar apenas os próprios dados, enquanto somente administradores podem incluir ou alterar remuneração, banco e chave Pix. As permissões são aplicadas no banco com RLS e funções validadas; não coloque esses campos em `company_members` nem em variáveis do navegador. Esta versão armazena números e informações digitadas, não imagens ou cópias de documentos.

Trate CPF, documentos, endereço, dados bancários e salário como dados pessoais restritos: limite o número de administradores, defina retenção e descarte adequados, e valide os procedimentos de admissão e obrigações legais com o responsável de RH/contabilidade antes de usar em produção.

### Superadmin global, Uazapi e empresas

A migração `20261130193100_add_platform_admin_and_company_controls.sql` cria o papel global de superadmin, a configuração protegida da Uazapi e os controles de ativação das empresas. Aplique todas as migrações no Supabase antes de publicar a nova versão.

#### WhatsApp Cloud API oficial da Meta

A migração `20261216204500_add_meta_whatsapp_cloud_api.sql` adiciona as credenciais criptografadas da Meta e a seleção manual do provedor. A API oficial usa Graph API `v27.0`; a Uazapi continua disponível e pode ser selecionada manualmente como alternativa. Não há failover automático. O webhook do provedor inativo confirma o recebimento sem processar mensagens, evitando que os dois provedores registrem a mesma conversa.

Publique as Edge Functions depois de aplicar a migração:

```sh
npx supabase db push --remote
npx supabase functions deploy whatsapp-cloud-admin
npx supabase functions deploy whatsapp-cloud-api
npx supabase functions deploy uazapi-webhook
```

Mantenha `UAZAPI_CONFIG_ENCRYPTION_KEY` nos secrets das Edge Functions; ela protege os tokens, o App Secret e o token de verificação com AES-GCM. Configure também `GISP_DOT_APP_URL=https://dot.gisp.com.br` e, se necessário, `GISP_DOT_ALLOWED_ORIGINS` com as outras origens HTTPS do frontend. Não coloque credenciais Meta em variáveis `VITE_*`, no Cloudflare Pages ou no Git.

Na **Administração global**, informe Phone Number ID, WABA ID, token de acesso, App Secret e um token de verificação aleatório com 20 a 256 caracteres. O token de acesso precisa incluir `whatsapp_business_messaging` e `whatsapp_business_management`, além do acesso ao número e WABA correspondentes. Os segredos não são devolvidos ao navegador. Use **Testar credenciais**, depois **Inscrever webhook na WABA**. Para ativar a Meta como principal, use **Ativar Meta como principal**, que testa o número, inscreve o app na WABA e muda o provedor ativo.

No Meta for Developers, configure a URL de callback apresentada na tela, informe o mesmo token de verificação e assine o campo `messages` no produto WhatsApp do App. O endpoint `whatsapp-cloud-api` não exige JWT porque a Meta não envia a sessão Supabase; o GET valida o desafio e as notificações POST são autenticadas pela assinatura HMAC `X-Hub-Signature-256` calculada com o App Secret. Ativar o provedor na aplicação não substitui a configuração do callback e da inscrição do campo no painel Meta.

A tela permite consultar os modelos existentes e enviar os três modelos utilitários sugeridos (`gisp_ponto_registrado`, `gisp_correcao_espelho` e `gisp_jornada_pendente`) para avaliação. A Meta decide a aprovação; somente modelos aprovados podem ser usados em mensagens modelo fora da janela de atendimento. O recebimento de comandos de ponto usa o número de telefone vinculado pelo colaborador. Remetentes sem número telefônico disponível no evento não podem ser associados automaticamente; esse fluxo não usa identificadores BSUID.

Para mudar de volta, conecte a instância Uazapi, configure o webhook e selecione **Usar Uazapi como reserva ativa** na administração global. A troca é manual: verifique o provedor ativo antes de cada mudança. A Uazapi não processa eventos quando a Meta está selecionada.

O superadmin não é criado pelo cadastro público. Primeiro crie/ative a conta normalmente; depois, no **SQL Editor** do Supabase, promova explicitamente o usuário confiável:

```sql
insert into public.platform_superadmins (user_id)
select id from auth.users
where lower(email) = lower('EMAIL_DA_CONTA_SUPERADMIN')
on conflict (user_id) do nothing;
```

Publique a Edge Function que salva a configuração global:

```sh
npx supabase functions deploy platform-config
npx supabase functions deploy uazapi-admin
npx supabase functions deploy uazapi-webhook
```

Antes de salvar o token pela tela **Administração global**, gere uma chave de criptografia e cadastre-a em **Supabase → Edge Functions → Secrets** como `UAZAPI_CONFIG_ENCRYPTION_KEY` (chave Base64 de 32 bytes). Por exemplo, gere o valor localmente com `openssl rand -base64 32`; não o adicione ao Git, às variáveis `VITE_*` ou ao Cloudflare Pages. Configure também `GISP_DOT_APP_URL` e, se necessário, `GISP_DOT_ALLOWED_ORIGINS` para permitir a origem do site. A interface aceita a URL HTTPS e o token global administrativo (`admintoken`); o token é gravado criptografado com AES-GCM, nunca devolvido ao navegador. Se trocar a chave de criptografia, informe novamente o token na configuração e use **Criar/configurar instância** para recriptografar o token da instância antes de descartar a chave anterior.

Depois de salvar URL/token, a tela global exibe a seção **Instância global de WhatsApp** e habilita **Criar instância e webhook**. Use-a para criar a instância global, leia o QR code com **Aparelhos conectados** no WhatsApp e atualize o status até confirmar a conexão. A criação também configura o webhook da instância para receber mensagens; o endpoint público valida o token da instância e ignora mensagens enviadas pelo próprio bot e mensagens de grupo. A chave de criptografia protege tanto o token administrativo como o token da instância.

Cada colaborador deve abrir **Ponto via WhatsApp** já autenticado no GISP Dot, gerar um código e enviar `VINCULAR <código>` do número que deseja associar ao número do WhatsApp conectado ao GISP Dot. O código vence em 10 minutos e só pode ser usado uma vez. O colaborador pode desvincular o número pelo próprio painel; um mesmo número não pode ficar associado a dois acessos.

Com o número vinculado, o bot aceita `PONTO` (abre o menu interativo em lista com as opções), `ENTRADA`, `INTERVALO`, `RETORNO`, `SAÍDA`, `INICIAR HE`, `FIM HE` e `AJUDA` (lista as opções por texto), além de botões de resposta rápida na Uazapi e comandos sem acento. O banco valida a sequência, a associação ativa e o estado da empresa; mensagens repetidas do webhook não duplicam marcações. O WhatsApp não coleta localização GPS. Essa integração exige uma conta/instância Uazapi ativa e conectada; confira **Edge Functions → Logs** se a criação ou entrega do webhook falhar.

Superadmins podem suspender ou reativar empresas. A suspensão bloqueia o registro de ponto, o acesso operacional e novos convites; motivo e alteração ficam registrados para auditoria. Para reativar, use novamente a tela global.

### Espelho mensal de ponto

O colaborador consulta o próprio espelho mensal; administradores escolhem qualquer colaborador ativo, inclusive para consultar o estado do aceite. O relatório apresenta as marcações em colunas de horários (entrada, intervalo, retorno e saída), com exportação CSV e impressão/salvamento em PDF. Dias sem jornada prevista são identificados como folga; ausências de marcação em dias previstos aparecem na área separada **Ocorrências**. Administradores editam e arquivam jornadas; arquivar preserva os vínculos atuais e o histórico, mas impede novos vínculos. Jornadas arquivadas podem ser reativadas.

### Turnos noturnos, escalas cíclicas e horas extras

A migração `20261208210000_add_overnight_overtime_and_rotating_shifts.sql` adiciona duração de turno configurável de 1 a 24 horas, data operacional por turno e escalas cíclicas configuráveis por dias consecutivos trabalhados/folga e data do primeiro plantão (por exemplo, 12x36 = turno de 12 horas, 1 dia trabalhado e 1 de folga). Jornadas semanais por dias fixos continuam disponíveis. O sistema agrupa as batidas pela data de início do turno, mesmo quando a saída ocorre após a meia-noite. O painel também carrega a sequência de uma jornada ainda aberta mesmo que ela tenha começado antes do período recente exibido, evitando oferecer uma nova entrada enquanto ainda falta encerrar ou corrigir a jornada anterior.

Há dois fluxos de hora extra: continuar trabalhando e registrar a saída ao terminar (o espelho sinaliza minutos trabalhados após o fim previsto), ou registrar `SAÍDA`, fazer o intervalo e depois `INICIAR HE` / `FIM HE` para um bloco separado. O espelho e o CSV exibem os horários e os minutos de HE para revisão administrativa. Essa apuração é operacional, não calcula adicional salarial, pagamento, banco de horas ou elegibilidade legal. A configuração de escala também não determina se um regime é permitido; valide a jornada, intervalos e acordos aplicáveis com RH/assessoria jurídica. A migração precisa ser aplicada no Supabase remoto antes de publicar a nova versão: `npx supabase db push --remote`.

Em **Ocorrências**, administradores revisam jornadas sem marcações, entradas/saídas ausentes, intervalos incompletos, sequências inválidas e horários diferentes dos cadastrados (para revisão manual, sem tolerância automática). Podem propor correções de marcações existentes ou uma marcação ausente, e registrar manualmente ausências justificadas/injustificadas, acordos, licenças, horas extras e créditos/débitos de banco de horas. Cada proposta exige justificativa e aceite ou rejeição do colaborador. As marcações originais permanecem imutáveis; correções só alteram o espelho após o aceite. Lançamentos manuais são auditáveis, mas não calculam automaticamente horas extras, adicionais ou saldos de banco de horas.

Após o fechamento do mês, o próprio colaborador pode confirmar eletronicamente o espelho. A Edge Function valida a sessão, recebe o IP dos cabeçalhos da plataforma e grava com horário do servidor o usuário, o hash e snapshot do espelho, o navegador, a versão do texto de aceite e o estado da localização. A pessoa pode permitir a captura de coordenadas pelo navegador ou assinar sem localização; se solicitar e negar ou não houver GPS, a assinatura continua e esse resultado é registrado. Propostas pendentes bloqueiam o aceite. Se correções ou lançamentos aceitos alterarem o conteúdo depois, o aceite anterior permanece como versão anterior e o colaborador precisa revisar e aceitar a nova versão.

Este é um registro eletrônico auditável baseado em conta autenticada e manifestação expressa, não uma assinatura qualificada ICP-Brasil nem garantia de validade jurídica em qualquer contexto. A MP nº 2.200-2/2001, art. 10, § 2º, admite outros meios para comprovar autoria e integridade quando aceitos pelas partes ou pela pessoa contra quem o documento é apresentado; a Lei nº 14.063/2020 distingue níveis de assinatura eletrônica. A adequação para obrigações de controle oficial de jornada, formatos trabalhistas, retenção e admissibilidade deve ser confirmada por assessoria jurídica e pelo responsável de RH. Consulte a [MP nº 2.200-2/2001](https://www.planalto.gov.br/ccivil_03/mpv/antigas_2001/2200-2.htm), a [Lei nº 14.063/2020](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l14063.htm) e as [orientações do MTE sobre REP](https://www.gov.br/trabalho-e-emprego/pt-br/assuntos/inspecao-do-trabalho/fiscalizacao-do-trabalho/Perguntas%20e%20Respostas%20REP).

Endereço IP e localização são dados pessoais. Informe a finalidade e a base legal aplicável no aviso de privacidade da empresa, limite o acesso e defina prazo de retenção. As coordenadas vêm do navegador e podem ser imprecisas ou falsificadas; não são prova antifraude nem rastreamento contínuo.

As migrações `20261202163000_add_schedule_editing_and_timesheet_acceptance.sql`, `20261203150100_add_manual_attendance_adjustments.sql`, `20261203161200_preserve_timesheet_signature_fingerprints.sql` e `20261203162600_add_auditable_timesheet_signature_capture.sql` precisam ser aplicadas no Supabase. Publique também a Edge Function `sign-timesheet` (`npx supabase functions deploy sign-timesheet`). A aplicação não altera nem exclui eventos originais de ponto; espelhos já aceitos continuam válidos enquanto não houver mudanças nos eventos ou lançamentos.

O diretório `supabase/` e o arquivo `supabase/config.toml` devem estar presentes no repositório. O CLI guarda o vínculo local do projeto em arquivos temporários ignorados pelo Git; não adicione esses arquivos nem credenciais ao commit.

## Cloudflare Pages

Conecte este repositório e a branch `main` a um projeto Pages:

- Comando de build: `npm run build`
- Diretório de saída: `dist`
- Variáveis de build: `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`

Use a URL e a chave publicável do projeto Supabase. Depois de criar o endereço Pages, inclua-o também nos URLs de redirecionamento de autenticação e configure `GISP_DOT_APP_URL` com esse endereço.

## O que já está conectado

- Cadastro, login, recuperação de senha e onboarding da empresa.
- Empresas, membros, jornadas e eventos de ponto persistidos no Postgres.
- Separação de dados por empresa com RLS; cada colaborador consulta apenas suas próprias marcações.
- Entrada, início/retorno de intervalo e saída validados no servidor. Os eventos de ponto são somente de inclusão e não podem ser alterados ou apagados pela aplicação.
- Geolocalização opcional capturada somente após a ação explícita de registrar ponto; coordenadas e precisão aproximada ficam vinculadas ao evento. Se a pessoa negar a permissão ou o GPS falhar, o ponto é salvo sem coordenadas e esse resultado fica registrado.
- Convites de colaboradores por e-mail via Edge Function.
- Registro de ponto via WhatsApp/Uazapi após configurar a instância global e vincular o número individual.
- Visão administrativa e individual calculadas a partir dos dados reais, com tema claro/escuro.

As coordenadas são uma referência fornecida pelo navegador e podem ser imprecisas ou falsificadas; não são prova antifraude nem rastreamento contínuo. A pessoa precisa permitir geolocalização no navegador e o site deve estar em HTTPS (localhost também é aceito para desenvolvimento). O mapa abre externamente no OpenStreetMap.

A integração WhatsApp/Uazapi registra eventos de ponto com a origem identificada e sem geolocalização. Correções de marcação são propostas e dependem do aceite do colaborador; o sistema não implementa decisão administrativa sobre correções rejeitadas, assinatura qualificada ICP-Brasil, regras completas de banco de horas ou geração de todos os arquivos legais de ponto. Defina acesso e retenção dos dados pessoais e valide requisitos trabalhistas e de LGPD antes de usar para controle oficial de jornada.
