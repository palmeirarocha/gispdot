# GISP Dot

Protótipo responsivo para gestão de ponto e jornada, com áreas administrativa e do colaborador, navegação entre painéis e temas claro/escuro.

## Executar

Abra `index.html` no navegador ou inicie um servidor estático na raiz do projeto:

```sh
python3 -m http.server 8000
```

Acesse `http://localhost:8000`. Não há dependências de build.

## Estado atual

Esta versão é uma demonstração de interface: os dados apresentados são ilustrativos e as marcações feitas pelo colaborador ficam somente no armazenamento local do navegador. Autenticação, persistência de produção, cálculos oficiais e exportação ainda precisam de um backend.

A integração Uazapi ainda não está conectada. Tokens da instância e de administrador devem ser mantidos no servidor, nunca enviados ou armazenados no navegador.
