---
impacto: capacidade_nova
secao: corrigido
titulo: "Contatos exportados abrem no Excel com cada título na sua coluna"
---

Em **Contatos › Exportar** há a opção **Exportar para Excel**: a planilha abre com
colunas prontas, e telefone, CPF e nascimento saem como texto, do jeito que estão no
cadastro. O arquivo CSV passou a usar ponto e vírgula, que é o que o Excel em
português separa; a importação do CRM lê os três formatos.

Quem tem um programa próprio lendo o CSV de contatos separado por vírgula precisa
ajustá-lo para ponto e vírgula.
