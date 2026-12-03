# EmpregaMap

Plataforma web full-stack de mapeamento geográfico de empregos e empresas com transparência salarial, cálculo de valor/hora, estimativa de deslocamento, comparador inteligente e conformidade com a LGPD (Lei nº 13.709/2018).

Repositório oficial: https://github.com/pedrosamuel25042011-cmyk/EmpregaMap

## Principais Recursos
- **Mapa Interativo (Leaflet + CARTO):** Marcadores em pílula estilo Airbnb coloridos pelo Semáforo de Rentabilidade (valor/hora), diferenciação entre empresas com vagas abertas e apenas mapeadas, e alternância automática de tema Claro/Escuro.
- **Geolocalização & ViaCEP:** Suporte simultâneo a GPS em tempo real e endereço base por CEP com autocompletar via ViaCEP, cálculo de distância e tempo estimado a pé, de ônibus e de carro/moto + linhas de ônibus locais.
- **Autenticação & Onboarding LGPD:** Login com E-mail/Senha, Google Sign-In, criação de conta com aceite explícito de Termos e LGPD, modal de permissão de localização pós-cadastro e perfil totalmente editável.
- **Privacidade & LGPD (Art. 18):** Central de consentimento granular, portabilidade (exportação `.json`), anonimização de avaliações e exclusão definitiva da conta (*Privacy by Design* no painel B2B — CEPs de candidatos nunca são expostos às empresas).
- **Comparador IA & Fila de Moderação 48h:** Comparação de custo-benefício líquido e qualidade de vida entre 2 ou 3 empresas + checagem automática pré-publicação com prazo de 48h.

## Como Executar Localmente (Windows)

1. Copie `.env.example` para `server/.env` (ou `.env` na raiz) e preencha suas chaves:
   ```env
   GEMINI_API_KEY=sua_chave_gemini
   CARTO_API_KEY=sua_chave_carto_basemaps
   GOOGLE_CLIENT_ID=seu_client_id.apps.googleusercontent.com
   ```
2. Inicie o servidor:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\start.ps1 3000
   ```
   Ou execute `start.bat`.
3. Acesse no navegador: `http://localhost:3000/`

## Contas de Teste (Ambiente Local)
- **Empresa / RH:** `rh@techpiaui.com.br` | Senha: `Empresa@2026`
- **Candidato:** `candidato@empregamap.com.br` | Senha: `Candidato@2026`
- **Moderador / Admin:** `admin@empregamap.com.br` | Senha: `Admin@2026`

## Estrutura do Projeto
- `server/Program.cs` — Servidor HTTP REST, autenticação, persistência JSON, proxy CARTO, integração Gemini e ViaCEP.
- `public/` — Interface SPA em HTML, CSS e ES Modules (`app.js`, `map.js`, `modals.js`, `geo.js`, `api.js`).
- `tests/verify.ps1` — Suíte de verificação ponta a ponta da API.
