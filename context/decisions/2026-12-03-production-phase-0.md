# Decisões da fase 0 da produção

Estado: aceites pelo utilizador em 03/12/2026. Por implementar. Fecha as linhas em aberto da fase 0 do [plano de transição](../features/production-transition-plan.md).

## Decidido

### Primeira entidade e primeiro administrador (03/12/2026)

A produção arranca com uma só entidade, a própria C4G, em regime de teste. O primeiro administrador é Hugo Romão, com uma conta de e-mail da C4G. O endereço entra apenas nos ficheiros privados do instalador, não neste repositório.

Motivo: uma entidade interna tolera as falhas de um piloto e não expõe dados de clientes enquanto a operação (backups, restauro, alertas) não estiver provada.

Consequências:

- O instalador de produção cria a entidade C4G e este administrador; a conta OIDC tem de existir e estar verificada no Keycloak de produção antes da instalação.
- A entrada de entidades clientes é uma decisão posterior, depois do piloto interno.

### Data de entrada (03/12/2026)

A produção entra em teste com a C4G antes do Natal de 2026. A recomendação dada foi janeiro; o utilizador escolheu antes do Natal.

Consequências:

- Cerca de três semanas para atualizar o pacote, criar a etiqueta, ensaiar com Docker real e montar a infraestrutura; nenhum destes passos foi ainda executado.
- O ensaio de restauro continua a ser condição de entrada, não se troca pela data. Se não couber, a data cede.
- Entre o Natal e o Ano Novo o ambiente fica em uso interno, sem clientes.

### RPO e RTO (03/12/2026)

Perda máxima de dados de 24 horas e recuperação em 4 horas, no máximo.

Motivo: uma cópia diária para fora do servidor é o que os scripts de backup já fazem; menos perda exigia arquivo contínuo do PostgreSQL, trabalho novo e por ensaiar.

Consequências:

- Cópia diária da Central, dos tenants e da base do Keycloak, guardada fora da VPS.
- O ensaio de recuperação num servidor limpo mede o tempo real e compara-o com as 4 horas; se exceder, ajusta-se o procedimento ou o valor, com registo.
- A rever antes de entrar a primeira entidade cliente.

### Responsável pela operação (03/12/2026)

Hugo Romão recebe os alertas, por e-mail, e decide um restauro.

Motivo: é quem tem acesso à VPS; nesta fase só a C4G usa a aplicação.

Consequências:

- Os alertas (aplicação em baixo, backup em falta, disco cheio) seguem para o seu e-mail; o endereço fica na configuração privada.
- Há uma só pessoa capaz de repor o serviço. Aceite para o teste interno; antes da primeira entidade cliente tem de haver uma segunda pessoa com acesso e runbook.

### Segredos (03/12/2026)

Os segredos de produção vivem em ficheiros privados na VPS, fora do repositório, com uma cópia de cada um num gestor de palavras-passe do operador.

Motivo: é o modelo já usado no staging e o que o pacote de produção espera; um cofre dedicado é mais um serviço a manter, sem justificação com um operador e uma entidade.

Consequências:

- Ficheiros em `/srv/c4g-production`, legíveis só pelo root e pelo UID do contentor que precisa deles.
- A chave de cifra dos backups tem cópia obrigatória fora da VPS; sem ela as cópias não se restauram.
- Nenhum segredo de produção é igual a um do staging; nenhum entra no repositório nem em conversas.
- Rotação sem calendário fixo: por suspeita de fuga, por saída de alguém com acesso e antes da primeira entidade cliente.

### Recolha de portugal2030.pt (03/12/2026)

Ligada em produção, no modo `facts-and-summary` (factos e resumo). A recomendação dada foi desligada e, depois, `facts`; o utilizador escolheu ligada e com resumo. No staging o modo decidido a 14/11/2026 é `facts`.

Âmbito: é o complemento das oportunidades (`OPPORTUNITY_COMPLEMENT_COLLECTION` no ambiente da API), que copia dados da página do aviso para a ficha. Corre na API, não exige worker de recolha, e não altera a decisão de 15/11/2026 de arrancar sem a recolha das fontes europeias.

Consequências:

- O `api.env` de produção deixa de ter `disabled` (o modelo `deploy/production/api.env.example` tem hoje esse valor).
- Os Termos e Condições do site não permitem copiar conteúdo sem autorização, salvo citação com a origem identificada ([registo no staging](../../deploy/staging/README.md)). A responsabilidade da escolha é do responsável pelo ambiente.
- A ficha mostra o resumo copiado com a indicação «Resumo publicado em portugal2030.pt» e a ligação para a página do aviso ([contrato](../features/opportunity-description-presentation.md)), o que corresponde à citação com origem identificada. Não é parecer jurídico: se o resumo for copiado na íntegra, a exceção de citação pode não cobrir; pedir autorização ao site elimina a dúvida.
- O modo `facts-and-summary` nunca correu no staging. Convém mudá-lo lá primeiro e ver uma recolha real antes de o ligar em produção.

### Requisitos legais (03/12/2026)

A política de privacidade, os termos de utilização e o registo de subcontratantes ficam prontos antes da entrada em teste, não apenas antes da primeira entidade cliente. A recomendação dada foi adiá-los; o utilizador escolheu fazê-los já.

Consequências:

- A aplicação não tem hoje nenhuma página nem ligação de privacidade ou termos (medido a 03/12/2026 em `frontend/src`). Mostrá-los é uma funcionalidade nova, com contrato próprio antes de implementar.
- Os rascunhos partem dos factos técnicos (dados guardados, localização, prazos de retenção, fornecedores: Cloudflare, Resend e alojamento da VPS). A publicação depende de revisão jurídica, que é do utilizador.
- Passa a ser trabalho com data: concorre com o pacote, o ensaio e a infraestrutura no prazo «antes do Natal».

Atualização do mesmo dia: depois de ver os [rascunhos](../legal/politica-de-privacidade.md), o utilizador decidiu que é ele a colocar a política de privacidade, mais tarde. Mostrar os textos na aplicação deixa de ser trabalho desta fase e não bloqueia a entrada em teste. Os rascunhos ficam em `context/legal/` como material de partida.

## Por decidir

Nada. As decisões de entrada da primeira entidade cliente (segunda pessoa de operação, revisão do RPO, rotação de segredos) ficam para depois do teste.
