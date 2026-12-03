# Registo de subcontratantes — RASCUNHO

**Rascunho técnico de 03/12/2026. Não publicar sem revisão jurídica.** Os factos técnicos vêm do repositório e das decisões registadas; os campos entre parênteses retos têm de ser preenchidos por quem contrata os serviços. Aplica-se à produção (`gcni.c4g.ai`), ainda não instalada.

| Fornecedor | Serviço | Dados a que tem acesso | Localização | Por confirmar |
| --- | --- | --- | --- | --- |
| [Fornecedor da VPS] | Alojamento do servidor onde correm a aplicação, as bases de dados e o serviço de autenticação | Todos os dados da plataforma, em disco. As bases não são cifradas em repouso pela aplicação | [País do centro de dados] | Nome legal, contrato de subcontratação (DPA), localização do centro de dados |
| Cloudflare | DNS e proxy dos domínios | Todo o tráfego entre o utilizador e o servidor passa pela Cloudflare; [confirmar se termina o HTTPS] | Rede global | DPA assinado; modo de TLS; se o tráfego é inspecionado fora da UE |
| Cloudflare R2 | Armazenamento de ficheiros | Faturas em PDF, ficheiros Excel PT2030 carregados pela Administração C4G, cópias de segurança das bases (cifradas no servidor antes do envio) | Jurisdição UE (o endereço configurado tem de ser `*.eu.r2.cloudflarestorage.com`; a aplicação recusa outro) | DPA; nome do bucket e da conta |
| Resend | Envio de e-mail | Endereço do destinatário, nome e conteúdo dos e-mails: convites, ativação de conta, recuperação de palavra-passe, validação de faturação | [Confirmar; empresa sediada nos EUA] | DPA; mecanismo de transferência internacional; região de envio |

## Não são subcontratantes

- **Keycloak** (autenticação) e **ClamAV** (antivírus): programas instalados no próprio servidor, sem envio de dados a terceiros. O ClamAV descarrega atualizações de assinaturas; não envia ficheiros.
- **portugal2030.pt**: fonte pública de onde a plataforma lê dados de avisos. Não recebe dados pessoais; vê o endereço IP do servidor.

## O que a plataforma não usa

Sem ferramentas de análise de tráfego, publicidade, mapas, fontes ou scripts de terceiros no frontend (verificado em `frontend/` a 03/12/2026). Sem serviços de inteligência artificial: o matching é determinístico.

## Perguntas para o jurista

1. A C4G é responsável pelo tratamento, subcontratante das entidades clientes, ou ambos conforme os dados?
2. O alojamento num servidor partilhado com o ambiente de testes (redes, volumes e credenciais separados) levanta alguma objeção?
3. Que cláusulas de transferência são necessárias para a Resend e para a Cloudflare?
