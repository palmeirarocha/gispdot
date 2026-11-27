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

## Configuração do Supabase

- Habilite autenticação por e-mail e defina os URLs de redirecionamento para o endereço local e o domínio publicado.
- A primeira conta cria a empresa e recebe o perfil de administradora.
- Configure SMTP próprio para convites e recuperação de senha em produção; o serviço de e-mail padrão do Supabase tem limites para desenvolvimento.
- Publique a Edge Function que envia convites:

```sh
npx supabase functions deploy invite-member
npx supabase secrets set GISP_DOT_APP_URL=https://SEU_DOMINIO
```

A função verifica o JWT e a função administrativa na empresa antes de usar a chave privilegiada, que permanece apenas no ambiente Supabase.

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
- Visão administrativa e individual calculadas a partir dos dados reais, com tema claro/escuro.

As coordenadas são uma referência fornecida pelo navegador e podem ser imprecisas ou falsificadas; não são prova antifraude nem rastreamento contínuo. A pessoa precisa permitir geolocalização no navegador e o site deve estar em HTTPS (localhost também é aceito para desenvolvimento). O mapa abre externamente no OpenStreetMap.

O fluxo por WhatsApp/Uazapi, ajustes auditáveis de ponto, regras completas de banco de horas e relatórios legais ainda não estão implementados. Defina acesso e retenção dos dados de localização e valide requisitos trabalhistas e de LGPD antes de usar para controle oficial de jornada.
