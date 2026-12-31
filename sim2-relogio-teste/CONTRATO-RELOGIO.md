# Contrato relógio ⇄ SIM 2 (teste 1: só a ligação)

Planilha de TESTE: "SIM 2 · TESTE RELÓGIO (dados de exemplo)" (1jVfefhnB50BtlkYAFqlfqysuvr_cVlk0sU4AYPDUL-U).
Nada aqui toca no SIM 2 oficial.

Tudo por GET no link /exec do script de teste, sempre com `chave=<CHAVE_RELOGIO da aba Config>`.
Resposta sempre JSON. Erro = `{"ok":false,"erro":"..."}` (chave, api, envio, data, sessao, min).

## 1. ping
`?api=ping&chave=K` → `{"ok":true,"versao":"teste-1","hora":"2026-12-31 02:00"}`

## 2. ler (o relógio lê o treino)
`?api=ler&chave=K[&data=2027-01-02]`
Sem data: hoje; se hoje não tiver agenda, o próximo dia que tiver.
```
{"ok":true,"data":"2027-01-02","sessoes":[
  {"s":"Principal","g":"Velocidade","t":"Velocidade","m":3800,"series":[
    {"o":1,"b":"Aquecimento","r":1,"m":400,"p":[{"x":1,"d":400,"t":"Livre solto","i":"d30"}]},
    {"o":3,"b":"Principal","r":3,"m":1200,"p":[{"x":4,"d":50,"t":"Livre forte","i":"@1:00"},
                                             {"x":1,"d":200,"t":"Livre solto","i":"d30"}]}]}]}
```
s = sessão (Principal | Dobra), g = grupo, t = nome no relógio, m = metragem (m),
o = ordem da série, b = bloco, r = rodadas, p = partes (x = repetições, d = distância, t = descrição,
i = intervalo: "d40" = 40 s de descanso, "@1:30" = saída a cada 1:30).
Série simples = 1 parte, r = 1. Composta 3x (4x50 + 200) = r 3 e 2 partes. Mostrar como uma série só.

## 3. gravar (o relógio grava a duração)
`?api=gravar&chave=K&envio=R-20270102-PRI-VEL-7f3a&data=2027-01-02&sessao=Principal&grupo=Velocidade&treino=Velocidade&ini=06:02&fim=07:48&min=106&marcas=1F,2A,3F,4P`
- envio: código único do treino gerado no relógio (6–60 caracteres: letras, números, - e _). Reenviar o mesmo é seguro: responde `"repetido":true` e não grava de novo.
- marcas: ordem + F (feita), A (alterei) ou P (pulei).
- O script calcula a metragem: F e A contam a planejada, P conta zero.
Resposta: `{"ok":true,"repetido":false,"envio":"...","metragem_prevista":3800,"metragem_feita":3600,"alterei":1}`
Grava 1 linha em Grupos_Sessao (duracao_status = Aguardando) e 1 linha por série em Execucao.

## Regras para o app
- Funcionar offline: baixar com `ler` antes do treino, guardar, marcar sem conexão, enviar com `gravar` no fim (fila; reenviar até `ok:true`).
- O /exec responde com redirecionamento 302: testar primeiro se o fenix 5X segue (makeWebRequest GET, responseType JSON).
