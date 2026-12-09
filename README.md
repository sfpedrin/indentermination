# Ludoteca

A biblioteca dos jogos do PC. Reúne os jogos da Steam, Epic, EA e Ubisoft (e programas adicionados na mão) numa vitrine só, com capas, tempo jogado, favoritos, etiquetas, coleções e anotações.

Versão atual: veja o arquivo [VERSION](VERSION).

## O que tem
- Procura os jogos instalados sozinha (Steam, Epic, EA, Ubisoft) e aceita programas, atalhos e arquivos `.bat` adicionados na mão.
- Capas, imagem de fundo e descrição vindas da Steam; outras lojas usam o SteamGridDB (chave gratuita, colada em Configurações).
- Abre o jogo pela loja ou pelo programa, abre a pasta e conta o tempo jogado (junto com o que a Steam já registrou).
- Visual "Vidro Aurora": painéis de vidro, luzes animadas no fundo, ícones desenhados e a arte do jogo cobrindo a janela na tela de cada jogo.
- Contas das lojas: Steam, GOG e Xbox trazem a biblioteca inteira, até os não instalados; Epic vem do launcher.
- Abertura animada (dá para desligar), janela maximizada ao iniciar e botões da janela que só aparecem com o mouse no canto.
- Jogos adicionados na mão ganham capa desenhada com o ícone do programa, busca automática na Steam e "Buscar capa e fundo" pelo nome.
- Explorar com busca nas lojas e uma tela para cada jogo (preço, imagens, tamanho do download e requisitos).
- Visual personalizável: 6 temas, cor de destaque, vitrine, lista ou prateleiras, letras, cantos e imagem de fundo.
- Navegação com controle (Xbox ou compatível) e atalhos para abrir a Ludoteca pelo controle e pelo teclado.
- Backup em arquivo, cópia automática diária e início junto com o Windows.

## Como rodar
Precisa do Node.js. Na pasta do projeto:

```
npm install
npm start
```

## Como gerar o instalador
```
npm run dist
```
O instalador sai em `instalador\Ludoteca Setup <versão>.exe`.

## Onde ficam os dados
Em `%APPDATA%\biblioteca-de-jogos` (biblioteca, capas e backups), só no próprio computador. Nada disso vai para este repositório.

## Versões
Formato `X.Y.Z`. Atualização normal sobe o segundo número, atualização grande sobe o primeiro e correção minúscula sobe o terceiro. Cada versão tem uma etiqueta `vX.Y.Z` no Git.
