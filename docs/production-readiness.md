# Operação do IntentSync · fase 7

O aplicativo continua limitado ao piloto com dados sintéticos na sandbox.
A aprovação dos testes locais não autoriza o uso de dados reais ou pagamentos.

## Preparar a imagem

1. Aplique o patch adequado numa cópia limpa. A base do patch acumulado é
   `865c92bf3b27242a3874e37cd66a21dd60ed8c1e`. O incremental pressupõe a fase 6.
2. Execute `npm ci --ignore-scripts` e `npm test`. O teste completo exige
   `INTENTSYNC_TEST_DATABASE_URL` apontando para um banco descartável
   `intentsync_test`. Nunca use o banco de produção para testes.
3. Use o fluxo Studio web do repositório para gerar o componente Rust/WASM,
   validar a versão, gravar o manifesto e construir a imagem ARM64 da mesma
   revisão. O ZIP de fontes não contém o componente privado gerado pelo CI.
   A publicação em main pode acionar a distribuição da imagem. Valide a revisão
   proposta em ambiente isolado antes de promover.
4. No ambiente da imagem, execute `node scripts/check-deployment.mjs`.
   O código de saída 1 indica bloqueios. A verificação é local. Ela não testa
   credenciais, autorização, entrega de e-mail, saldo ou persistência remota.
   A etapa do CI usa uma origem de exemplo. Repita com a configuração efetiva.
5. Configure NODE_ENV=production e PUBLIC_ORIGIN com a origem HTTPS exata,
   sem barra final. O proxy deve preservar Origin. POST com cookie exige
   Origin. Mantenha a chave privada do proprietário fora do serviço web.
   Inicie com um processo por instância e afinidade de sessão. Sessões,
   limites e monitoramento são locais ao processo. Use limites também no proxy.
6. Prefira PostgreSQL gerenciado com TLS verificado e recuperação pontual.
   Em SQLite, monte o volume persistente antes de iniciar e mantenha uma
   instância única. Confirme permissão de escrita do UID 10001 e verifique
   os caminhos WORKSPACE_DB_PATH e EVIDENCE_DIR no volume correto.

## Verificar e recuperar

- GET /health indica que o processo responde. O Docker verifica essa rota.
  GET /api/readiness testa o armazenamento. Retire a instância do tráfego
  de gravação se retornar 503. A interface pode continuar em prévia.
- Permita ao menos 35 segundos para desligamento. SIGTERM interrompe a
  aceitação de novas conexões. Após 30 segundos o processo sai com falha
  se ainda houver trabalho. Reconcilie operações pendentes antes de repetir.
- Se PostgreSQL estiver indisponível, restaure a conexão original e aguarde
  pelo menos cinco segundos antes da nova sondagem. Preserve DATABASE_URL.
  Nunca alterne para SQLite como recuperação automática.
- Se o arquivo SQLite ou o volume mudar durante a execução, o serviço recusa
  a substituição. Para uma restauração deliberada, pare o processo, valide a
  cópia e reinicie. Antes de atualizar, faça snapshot consistente do volume
  completo com o serviço parado, incluindo recibos, banco, WAL e SHM.
- Para PostgreSQL, faça um backup antes da publicação e teste a restauração
  em banco isolado. Valide acesso a um workspace de teste, recibos e registros
  pendentes. Compare o ponto restaurado com a auditoria remota. Uma gravação
  pode ter sido aceita após o backup. Não repita chamadas automaticamente.
- Em regressão, pause as gravações e volte à imagem anterior pelo digest,
  preservando o banco compatível. Esta fase não altera o esquema. Reabra o
  tráfego após readiness 200, verificação de /api/release e teste de restauração
  de um workspace sintético. Não registre chaves, OTP ou tokens nos chamados.
