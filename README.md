# Story Saver (Teste Local — Manifest V3)

Extensão de exemplo em **Manifest V3** para testar detecção e download de mídia visível (`<img>` e `<video>`) na aba ativa do Instagram.

## Como carregar no Google Chrome

1. Abra `chrome://extensions` no Chrome.
2. Ative a opção **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** (*Load unpacked*).
4. Selecione esta pasta (`insta-story-downloader`).
5. Fixe a extensão na barra do navegador para facilitar os testes.

## Como testar

1. Abra um story no Instagram (`https://www.instagram.com/stories/...`).
2. Clique no ícone da extensão **Story Saver**.
3. A extensão analisa a mídia visível na aba ativa e exibe os botões de download.

## Observações técnicas

- **Permissões mínimas:** usa apenas `activeTab`, `scripting` e `downloads` (só roda quando você clica no ícone da extensão).
- **Story ativo + carrossel:** prioriza a mídia do story ativo no topo da lista e também exibe as imagens visíveis nos cards laterais do carrossel para download.
- **Fotos (`<img>`):** busca a maior resolução disponível via `srcset` / `currentSrc` e baixa pelo `chrome.downloads`.
- **Vídeos (`<video>`):** quando o player entrega uma URL `https://` direta, o download funciona imediatamente. Quando o Instagram usa streaming segmentado **MediaSource (`blob:`)**, o botão **Gravar e baixar vídeo** usa `captureStream()` + `MediaRecorder` no navegador: reinicia o story, captura vídeo + áudio em tempo real com um painel flutuante na tela e salva o arquivo (`.mp4` ou `.webm`, conforme suporte do navegador) ao terminar.

## Aviso de uso

Use apenas para fins de estudo/teste com seus próprios stories ou conteúdos para os quais você tenha permissão, respeitando direitos autorais, privacidade e os Termos de Uso do Instagram.
