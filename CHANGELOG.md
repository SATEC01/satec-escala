# Changelog — Escala SATEC

Todas as alterações relevantes do projeto são documentadas neste arquivo, seguindo o padrão [Semantic Versioning](https://semver.org/lang/pt-BR/) (`MAJOR.MINOR.PATCH`):

- **MAJOR (`x.0.0`)**: mudanças estruturais ou incompatíveis.
- **MINOR (`1.x.0`)**: novas funcionalidades ou melhorias relevantes.
- **PATCH (`1.0.x`)**: correções de bugs e pequenos ajustes.

---

## [2.0.0] — 2026-12-24
### Adicionado
- Suporte a duas equipes simultâneas de serviço 24h (**SUP IOP** e **SUP COM**), com ativação do segundo turno (`turno2`) e cadastro de efetivos em coleção dedicada por ID.
- Separação da visualização por efetivo: usuários **IOP** e **COM** acessam exclusivamente os dados da própria equipe (escala, quantitativo, indisponibilidades, permutas, prévia, agenda e impressão), enquanto a conta **Master** visualiza ambas as equipes em conjunto com seletor **Todos | IOP | COM** no cabeçalho.
- Configuração e integração de três agendas no **Google Agenda**: **Convite** (compartilhada, com separação interna por turno), **Escala IOP** e **Escala COM**, aplicadas na publicação mensal, limpeza e sincronização automática de permutas.

### Alterado
- Reorganização do formulário de cadastro/edição de usuários em **Configurações**, removendo o campo manual de antiguidade (novos cadastros iniciam em `99`, ajustados via arrastar e soltar na tabela).
- Ocultação da coluna **Efetivo** na tabela de usuários em **Configurações** para usuários não administradores.
- Campos de ID do **Google Agenda** em **Configurações** reorganizados verticalmente um abaixo do outro.

### Removido
- Remoção do **Mapeamento CRTEC**, após a migração definitiva das referências da legenda `S` para `N` na base de dados.

---

## [1.5.2] — 2026-12-22
### Alterado
- Remoção da indicação de tamanho/orientação de papel nos botões de seleção de relatório da aba **Impressão**.
- Formatação do campo **PERÍODO** na folha de **Escala** com zero à esquerda (`dd/mm/yyyy`).
- Simplificação dos títulos na barra da aba **Impressão** (`Escala: MMM/YYYY`, `Etapas de 10x: MMM/YYYY` e `Adicional noturno: MMM/YYYY`), remoção dos subtítulos e alteração do botão para **Imprimir**.

---

## [1.5.1] — 2026-12-22
### Alterado
- Opção **Adicional Noturno** mantida sempre visível na aba **Impressão**, exibindo um aviso claro quando não houver funcionário civil (`CV`) de serviço na competência selecionada.

---

## [1.5.0] — 2026-12-22
### Adicionado
- Novo relatório **Adicional Noturno** (*Quadro de Horário de Trabalho Noturno*, A4 retrato) na aba **Impressão**, exibido automaticamente quando há ao menos um supervisor civil (`CV`) escalado no mês.
- Seletor automático de **Supervisor (CV)** na barra da impressão quando houver mais de um supervisor civil escalado no mês, além de seleção da **Assinatura** e da **Data** do documento.
- Novos campos **Adicional Noturno — Início** e **Adicional Noturno — Término** no card **Sistema** (com cálculo automático da carga horária noturna por serviço e do total mensal).
- Campo opcional **Nome completo** no cadastro/edição de usuários (armazenado em `roster_private`) para exibição no relatório de Adicional Noturno.

---

## [1.4.0] — 2026-12-22
### Alterado
- Separação independente entre **Admin** e **Escalante** na tabela e no modal de cadastro de usuários (usuários **Admin** mantêm acesso total às funções de escalante e administração, mas não são mais forçados como Escalante).
- Impressões de **Escala** e **Etapas** agora determinam o nome do escalante exclusivamente entre usuários ativos marcados como **Escalante = Sim** (por ordem de antiguidade).

### Adicionado
- Exibição do campo **Versão** no cabeçalho da aba **Sobre** (lido automaticamente do `package.json`).
- Criação do arquivo `CHANGELOG.md` para registro contínuo das versões.

---

## [1.3.0] — 2026-12-22
### Adicionado
- Novo card **Sistema** na aba **Configurações**, centralizando parâmetros operacionais sem valores fixos no código:
  - Campo opcional **Graduações** com normalização automática de espaços e separadores (`, . ; : |`).
  - Edição pela interface de **Início do turno**, **Duração do turno**, **CH Instrução**, **Efetivo TIOP**, **Local / OM** e **Descrição padrão do serviço**.

### Alterado
- Migração dos campos **Quantidade máxima de serviço** e **Folga mínima** do card **Serviço 24h** para o card **Sistema**.
- Campo **Graduação** no cadastro de usuários e no histórico programado passou a usar dinamicamente a lista configurada em **Sistema** (não obrigatório).

---

## [1.2.0] — 2026-12-21
### Adicionado
- Nova impressão **Planilha de Controle de Etapas** em formato A4 paisagem na aba **Impressão** (visível para todos os usuários, listando militares escalados por ordem de antiguidade com marcação `SP` nos dias de serviço).
- Novos campos em **Parâmetros da Unidade**: **Ch CTR**, **OM ou Setor**, **Ramal** e **Tipo de Etapa**.

### Alterado
- Destaque dos botões **Escala** e **Etapas** em linha exclusiva no topo da aba **Impressão**.

### Corrigido
- Layout dos campos em **Parâmetros da Unidade** e exibição clara de mensagens de erro ao salvar configurações no Firestore.

---

## [1.1.0] — 2026-12-21
### Alterado
- **Histórico e Alterações Programadas do Efetivo** ordenado em ordem crescente de data de vigência.
- Proteção contra exclusão de alterações já executadas e de registros de carga inicial (base), mantendo exclusão apenas para alterações futuras agendadas.
- Adição do filtro **Somente agendadas** na listagem do histórico temporal.
- Remoção do assistente único de migração do histórico temporal após conclusão da carga inicial.

---

## [1.0.0] — 2026-12-18 (09:10)
### Lançamento inicial
- Versão oficial de lançamento anunciada para a equipe **TIOP BSB**:
  - Gestão mensal de escala 24h, quantitativo, projeção prévia, indisponibilidades e permutas (casada e simples).
  - Publicação no Google Agenda, exportação CRTEC e impressão oficial da escala.
  - Perfis de acesso (Supervisor, Escalante e Admin), PWA instalável, notificações push, logs de auditoria, modo manutenção e backup/restauração da base de dados.
