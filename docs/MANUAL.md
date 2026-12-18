# Ressoa — Manual de instalação e uso

O Ressoa transforma uma pregação (ou qualquer vídeo falado) em **cortes verticais 9:16 legendados**, prontos para
Reels, Shorts e TikTok. Tudo roda **no seu computador**; a internet só é usada para baixar vídeo do YouTube e
para a IA (com as **suas** chaves).

---

## 1. Instalar

### Windows (10 ou 11, 64 bits)

1. Abra o arquivo **`Ressoa-1.0.0-x64-Setup.exe`**.
2. O Windows deve mostrar **"O Windows protegeu o computador"** (SmartScreen). Isso acontece porque o instalador
   ainda não tem assinatura digital paga — não é vírus.
   Clique em **Mais informações** → **Executar assim mesmo**.
3. Siga o instalador. No fim, o Ressoa aparece no menu Iniciar.

> O FFmpeg (o "motor" que lê e exporta vídeo) já vem dentro do instalador. Não precisa instalar mais nada.

### Mac (Apple Silicon: M1, M2, M3, M4…)

1. Abra o arquivo **`Ressoa-1.0.0-arm64.dmg`** e arraste o **Ressoa** para a pasta **Aplicativos**.
2. Na primeira vez, o macOS avisa que o app é de um **desenvolvedor não identificado** (ainda não tem assinatura da
   Apple). Para abrir:
   - Em **Aplicativos**, clique com o **botão direito** (ou Control + clique) no Ressoa → **Abrir** → **Abrir**.
   - Se não aparecer o botão "Abrir": **Ajustes do Sistema → Privacidade e Segurança**, role até o aviso do Ressoa
     e clique em **Abrir Mesmo Assim**.
3. Das próximas vezes, abre normalmente.

> Macs com processador Intel não estão cobertos por este instalador.

---

## 2. Primeiro uso: colocar as chaves de IA

O app não pede login nem token. Para a IA funcionar (escolher cortes, estudar edições, transcrição rápida), ele usa
**chaves suas** dos serviços de IA. Elas ficam guardadas **só neste computador, criptografadas**, e vão direto para
cada serviço.

1. No topo do app, clique em **Configurações**.
2. Na seção **Chaves de IA**, cole a chave e clique em **Guardar chaves**. Ao lado de cada uma aparece
   "guardada ••••1234" (só o final, por segurança). **Apagar** remove a chave do computador.

| Chave | Para que serve | Onde pegar |
|---|---|---|
| **Gemini (Google)** — a mais importante | Assiste os vídeos no *Estudar edição* e escolhe cortes | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) → *Create API key* |
| **Groq** | Transcrição **na nuvem** (rápida) e 1ª tentativa na escolha de cortes | [console.groq.com/keys](https://console.groq.com/keys) → *Create API Key* |
| **Claude (Anthropic)** — opcional | Reserva quando as outras falham ou demoram | [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) → *Create Key* |

Basta **uma** chave para começar (de preferência a do Gemini). Com as três, o app tem reserva.
O uso consome a cota/créditos **da sua conta** em cada serviço.

---

## 3. O caminho de um vídeo: 1 Vídeo → 2 Cortes → 3 Legenda → 4 Edição → 5 Publicar

### 1 · Vídeo
- **Do YouTube:** cole o link. **Do computador:** escolha o arquivo.
- Escolha o que fazer:
  - **Gerar cortes** — a IA escolhe os melhores trechos (35 s a 1 min, sem trechos de música). Cria um projeto com
    um timeline por corte e mais um com o **vídeo completo já legendado**, para cortes manuais.
  - **Transcrever este vídeo** — para um vídeo que **já está cortado**: transcreve tudo e monta o projeto 9:16 com
    legenda simples.
- **Onde transcrever:**
  - **No computador** — grátis e sem enviar o áudio. Na primeira vez o app baixa o transcritor; é mais lento.
  - **Na nuvem** — rápido; usa a sua chave do **Groq**.

### 2 · Cortes
- Cada corte é um timeline. Assista, ajuste o começo e o fim, apague o que não quiser.
- **Aumentou um corte?** A fala do trecho novo ainda não tem legenda: use **Retranscrever** (na Legenda) para
  transcrever de novo e **Relegendar** para refazer a legenda com o estilo escolhido.

### 3 · Legenda
- Escolha o estilo (modelos prontos ou os seus). Ajuste fonte, cor, posição e destaques.
- Dá para legendar **todos os cortes**, só o timeline atual, ou **trechos que a IA escolhe**.
- **Estudar legenda:** coloque vídeos de referência; a IA cria um modelo de legenda parecido.

### 4 · Edição
Abas da edição (algumas só aparecem quando fazem sentido):
- **Estudar edição** — coloque vídeos com a edição que você quer repetir. A IA estuda o vídeo **inteiro** e cria um
  **modelo de edição** (ritmo, zooms, transições, legendas, peças). Tipos novos de legenda viram modelos separados.
- **Recorte** — enquadramento 9:16 da pessoa que fala.
- **Animações**, **Vídeo**, **Transições**, **Sons**, **Trilha** — efeitos por categoria.
- **Tudo de uma vez** — aplica um estilo completo (legenda + edição) em um clique.
- **Limpeza** — tira pausas longas e vícios de fala.

### 5 · Publicar
- Escolha os cortes e exporte (MP4 9:16) para a pasta que quiser.

---

## 4. Salvamento e arquivos

- **Salvar projeto:** botão de disquete no topo (arquivo `.reacut`).
- **Salvamento automático:** o app guarda sozinho o trabalho em andamento. Se ele fechar sem salvar, ao abrir de
  novo aparece **Recuperar edição anterior**.
  - Windows: `%APPDATA%\ressoa-editor\autosave.reacut`
  - Mac: `~/Library/Application Support/ressoa-editor/autosave.reacut`
- **Chaves de IA:** `ai-keys.dat`, na mesma pasta (criptografado pelo sistema; não funciona copiado para outro
  computador).
- **Desinstalar (Windows):** Configurações do Windows → Aplicativos → Ressoa → Desinstalar. A pasta acima fica, com o
  salvamento automático e as chaves; apague-a se quiser limpar tudo.

---

## 5. Problemas comuns

| O que aparece | O que fazer |
|---|---|
| "Coloque uma chave de IA em Configurações › Chaves de IA" | Falta chave. Veja o passo 2. |
| "Para transcrever na nuvem, coloque a chave do Groq…" | Coloque a chave do Groq ou escolha **No computador**. |
| A IA dá erro de cota ou de limite | A conta daquela chave ficou sem cota. Espere, use outra chave ou ponha a do Claude como reserva. |
| "A IA demorou demais para responder" | Internet lenta ou serviço ocupado. Tente de novo. |
| Windows: "O Windows protegeu o computador" | Normal na instalação: **Mais informações → Executar assim mesmo**. |
| Mac: "não pode ser aberto, desenvolvedor não identificado" | Botão direito → **Abrir** (passo 1). |
| Vídeo não abre ou a exportação falha | Feche e abra o app. Em **Configurações** aparece se o FFmpeg está funcionando. |
| O app fechou no meio do trabalho | Abra de novo e clique em **Recuperar edição anterior**. |

---

## 6. Sobre

- Versão 1.0.0 — uso local, sem conta. A assinatura com token de acesso virá depois.
- Baseado no **ReaCut** (licença MIT). O FFmpeg incluído é distribuído sob GPL; detalhes em
  `THIRD_PARTY_NOTICES.md` e na pasta `resources/media-tools` do app instalado.
