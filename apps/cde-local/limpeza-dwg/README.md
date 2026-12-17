# Limpeza de DWG de arquitetura

Prepara a planta de arquitetura para servir de base aos projetos de instalações. Roda no servidor
do escritório, ao lado do servidor CDE, sem AutoCAD.

## O que faz

1. **Separa os pavimentos.** Quando o arquivo traz mais de uma planta, gera um arquivo por planta.
   Cada mancha contínua de linhas é uma planta. O nome vem da vista do Revit, porque os blocos
   exportados terminam com o nome da vista (ex.: `...-1084975-02 LAYOUT PAV_ TIPO`).
2. **Escolhe a escala.** Usa a menor escala da lista em que a planta cabe na área útil da A0
   (`folha` em `regras.json`).
3. **Apaga:**
   - cotas, menos as cotas de nível;
   - textos, menos nome e área dos ambientes;
   - hachuras, inclusive dentro dos blocos;
   - indicações de corte e vista;
   - atributos dos blocos;
   - as folhas (paper space) do arquivo de origem.
4. **Organiza os layers:**

   | Layer          | Cor | O que vai nele                                        |
   |----------------|-----|-------------------------------------------------------|
   | `a-alvenaria`  | 7   | paredes                                               |
   | `a-layout`     | 8   | mobiliário, marcenaria, equipamentos, luminárias      |
   | `a-hidraulica` | 1   | louças e metais (bacia, lavatório, cuba, pia, tanque…) |
   | `a-textos`     | 1   | nome e área dos ambientes, cotas de nível, título     |

   Dentro dos blocos movidos, tudo passa para o layer 0 com cor *ByBlock*. Assim o bloco assume
   a cor do layer novo.
5. **Ajusta os textos:** Arial, saindo impressos com 1,8 mm (régua 18) em qualquer escala; no
   desenho, a altura é 1,8 mm x escala (1:50 -> 90 mm). O título do pavimento, abaixo da planta,
   sai com 5 mm impressos (`texto` em `regras.json`).
6. **Grava** `A-<pavimento>.dwg` na pasta de saída: a pasta `A-` do empreendimento.

O que não tem regra (portas, janelas, pisos, pilares, eixos) fica no layer original. Esses itens
aparecem no relatório em `layers_sem_regra` e `blocos_sem_regra`. Para classificar um deles,
acrescente o padrão em `regras.json`.

## Pelo SmartEasyWEB

O uso normal é pela tela *Gestão Técnica → Limpeza de DWG* do empreendimento. O servidor CDE roda
este script. A preparação do servidor está no README do `cde-local`, seção "Limpeza de DWG de
arquitetura".

## Instalação no servidor

1. Instale o Python 3.10 ou mais novo.
2. Instale as dependências:
   ```bat
   pip install -r requirements.txt
   ```
3. Instale o ODA File Converter (gratuito, opendesign.com). Ele converte DWG para DXF e de volta.
4. Indique onde está o conversor. Use `--oda` ou a variável `ODA_FILE_CONVERTER`, por exemplo
   `C:\Program Files\ODA\ODAFileConverter 26.10.0\ODAFileConverter.exe`.

## Uso

```bat
python limpeza_dwg.py "\\srv-int\...\643-hdauf-hbsaude\Terceiros\ARQ-100.dwg" --saida "\\srv-int\...\643-hdauf-hbsaude\A-"
```

- `--formato DXF`: grava DXF em vez de DWG (não precisa do ODA para a saída).
- `--nomes '{"02 LAYOUT PAV_ TIPO": "TIPO"}'`: renomeia pavimentos.
- `--json`: resultado em JSON, para o servidor CDE.

Num serviço do Windows, use o caminho de rede (`\\srv-int\...`) e não a letra da unidade (`Z:`):
serviços não enxergam unidades mapeadas.

## Testes

```bat
python -m unittest test_limpeza_dwg.py
```
