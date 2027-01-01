# DANAT · Área do aluno

App web dos masters da DANAT Assessoria (treinos da semana, treino concluído e PSE).
Dados no Supabase, protegidos por RLS. A chave no config.js é a chave pública (publishable).

Mensalidade: aba "Mensalidades" do treinador (valor por aluno, Pix, dia de vencimento, tolerância).
Regras no banco em supabase/cobranca.sql (o bloqueio vale no Supabase, não só na tela). Os dados do Pix ficam só no banco.
