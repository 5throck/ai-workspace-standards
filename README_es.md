---
translated_from_hash: 61d47eda0446a75da3aa0ced1b7d85dcb66e234ed99ca92d886f359eaf255a62
sync_version: 4
---

**Idiomas**: [English](README.md) · [한국어](README_ko.md) · [Español](README_es.md) · [日本語](README_ja.md)

---

# Estándares del Espacio de Trabajo de IA (AI Workspace Standards)

> **Configuración maestra para Vibe Coding y Harness Engineering en todas las herramientas de codificación de IA.**

Este repositorio define los estándares compartidos del espacio de trabajo utilizados por cada proyecto bajo la raíz del workspace. Está diseñado para ser clonado directamente como la raíz del espacio de trabajo (`C:\git` en Windows · `~/git` en macOS/Linux) para que todos los proyectos hereden automáticamente el mismo comportamiento de la IA, flujo de trabajo y reglas de calidad.

## 🎥 Resumen en video

[![co-workspace — resumen en video](https://i.ytimg.com/vi/q_creOFes7I/maxresdefault.jpg)](https://www.youtube.com/watch?v=q_creOFes7I)

Una introducción en video a **co-workspace** por [SungHyuk Park](https://www.youtube.com/@SungHyukPark1997).

---

## ¿Qué es esto?

El desarrollo moderno asistido por IA requiere más que simples prompts; requiere **contratos de comportamiento consistentes y obligatorios** que cada herramienta de IA siga en cada proyecto. Este repo proporciona:

| Interés | Archivo | Audiencia |
|---------|------|----------|
| Estándares compartidos del workspace | [`CONSTITUTION.md`](CONSTITUTION.md) | Todas las herramientas de IA |
| Índice de agentes compartido (dispatcher ligero) | [`AGENTS.md`](AGENTS.md) | Todas las herramientas de IA — Hermes Agent lee este archivo de forma nativa |
| Comportamientos de Claude Code | [`CLAUDE.md`](CLAUDE.md) | Claude Code (CLI + Desktop) |
| Comportamientos de Gemini / Antigravity | [`GEMINI.md`](GEMINI.md) | Gemini CLI + motor Antigravity |
| Comportamientos de Codex | [`CODEX.md`](CODEX.md) | Codex (CLI + Desktop App) |
| Referencias operativas de flujos de trabajo | [`docs/governance/agents/`](docs/governance/agents/) | Todas las herramientas de IA (destinos de punteros de AGENTS.md, ADR-0090) |
| Historial de cambios | [`CHANGELOG.md`](CHANGELOG.md) | Todos |

### Dos Filosofías, Un Estándar

**Vibe Coding** - La IA toma el volante. El desarrollador describe la intención; los agentes de IA (PM $\rightarrow$ Arquitecto $\rightarrow$ Diseñador $\rightarrow$ Programador $\rightarrow$ Ejecutor de Pruebas) ejecutan el flujo de trabajo completo de forma autónoma. Estos estándares definen las barreras de seguridad que mantienen la ejecución autónoma segura y auditable.

**Harness Engineering** - El desarrollador permanece en el ciclo. Las herramientas de IA son instrumentos de precisión: ediciones quirúrgicas, planes explícitos, puertas de revisión obligatorias. Estos estándares definen el "arnés" (harness) que mantiene la salida de la IA predecible y revisable.

---

### Perfiles de País Integrados

El soporte de jurisdicción coreana viene incluido con el workspace: un **perfil de país KR** (vea el ejemplo en [`templates/co-news/docs/countries/KR.md`](templates/co-news/docs/countries/KR.md)), seis **habilidades `k-*` de datos con alcance KR** (búsqueda de estatutos `k-law`, disclosures `k-dart`, estadísticas `k-kosis`, datos de mercado `k-krx`, macro-financiero `k-ecos`, datos públicos `k-opendata`), y configuración de país por proyecto (`variant.json` `country_config`). Un proyecto declara su país objetivo; los proyectos KR reciben automáticamente las habilidades k-*, los anclajes regulatorios coreanos y el bloque de API keys del país en `.env.sample`. Los perfiles de país se entregan por variante/proyecto en lugar de en la raíz del workspace — vea [`templates/common/docs/country-profiles.md`](templates/common/docs/country-profiles.md) para la referencia compartida. Variantes que actualmente incluyen un perfil KR: co-abap, co-architect, co-consult, co-deck, co-export, co-hr, co-newbiz, co-news, co-price, co-safety y co-work.

---

## Prerrequisitos

**Antes de usar este espacio de trabajo**, asegúrese de tener instalado el software requerido:

> **📖 Guía Detallada**: Vea [Primeros Pasos](docs/guides/getting-started.md) para obtener instrucciones completas de instalación y solución de problemas.

### Herramientas Imprescindibles

| Herramienta | Versión | Propósito | Instalación |
|------|---------|---------|---------|
| **Git** | 2.x+ | Control de versiones, automatización de hooks | [git-scm.com](https://git-scm.com/downloads) |
| **Bun** ⭐ | 1.x+ | Scripts de TypeScript, creación de proyectos (REQUERIDO) | `curl -fsSL https://bun.sh/install \| bash` |

**CAMBIO IMPORTANTE**: Bun ahora es **obligatorio** para la creación de proyectos (reemplaza el código inline de Python/PowerShell).

### Herramientas Opcionales

| Herramienta | Propósito | Instalación |
|------|---------|---------|
| **GitHub CLI (gh)** | Automatización de PR | [cli.github.com](https://cli.github.com/) |

### Verificación Rápida

```bash
# Verificar herramientas esenciales
git --version    # Debería mostrar 2.x.x
bun --version    # Debería mostrar 1.x.x
gh --version     # Opcional: automatización de PR
```

**Instalar herramientas faltantes**: Vea [Primeros Pasos](docs/guides/getting-started.md#-essential-software-must-have) para instrucciones detalladas de instalación.

---

## Inicio Rápido

### 0. Instalar prerrequisitos (si aún no están instalados)

```bash
# Instalar Bun (REQUERIDO) — https://bun.sh/docs/installation
curl -fsSL https://bun.sh/install | bash   # Unix/Linux/macOS
powershell -c "irm bun.sh/install.ps1 | iex"  # Windows

# Verificar instalación
git --version
bun --version
```

> **Nota**: `scripts/install-bun.sh` e `install-bun.ps1` han sido eliminados. Instale Bun directamente desde [bun.sh](https://bun.sh) antes de usar cualquier script del espacio de trabajo.

### 1. Clonar como raíz del espacio de trabajo

```bash
# Windows
git clone https://github.com/5throck/ai-workspace-standards.git C:\git

# macOS / Linux
git clone https://github.com/5throck/ai-workspace-standards.git ~/git
```

### 2. Abrir Claude Code

```bash
claude
```

> Los hooks de Git (`.githooks/`) se configuran automáticamente al iniciar la primera sesión de Claude a través del hook `SessionStart` en `.claude/settings.json`; no es necesario realizar `git config` manual.

### 3. Crear tu primer proyecto

```bash
# Predeterminado (última plantilla, variante co-develop) — todas las plataformas
bun scripts/new-project.ts "nombre-de-mi-proyecto"

# Especificar una variante
bun scripts/new-project.ts "nombre-de-mi-proyecto" --variant co-develop

# Usar una versión específica de la plantilla (ver disponibles: bun scripts/list-template-versions.ts)
bun scripts/new-project.ts "nombre-de-mi-proyecto" --version 0.6.0
```

#### Plataformas compatibles (8 herramientas, 4 perfiles)

Ocho herramientas de IA se asignan a cuatro perfiles de plataforma. Seleccione los perfiles con `--platform` (ADR-0100).

| Herramienta | Perfil | Archivo de instrucciones |
|-------------|--------|--------------------------|
| Claude Code CLI, Claude Code Desktop App | `claude` | `CLAUDE.md` |
| Gemini CLI, Antigravity IDE, Antigravity CLI | `antigravity` | `GEMINI.md` |
| Codex CLI, Codex Desktop App, Codex IDE extension | `codex` | `CODEX.md`, `.codex/` |
| Hermes Agent | `hermes` | `HERMES.md`, `.hermes/` |

Orca es un host que ejecuta estas herramientas; los lanzamientos con tier fijado pasan por `bun scripts/orca-dispatch.ts` (guía: [`docs/guides/orca-platform-integration.md`](docs/guides/orca-platform-integration.md)).

```bash
# Todos los perfiles (predeterminado)
bun scripts/new-project.ts "nombre-de-mi-proyecto" --platform all

# Un solo perfil
bun scripts/new-project.ts "nombre-de-mi-proyecto" --platform claude

# Una lista separada por comas conserva la unión de los archivos de los perfiles elegidos
bun scripts/new-project.ts "nombre-de-mi-proyecto" --platform claude,codex
```

- `--platform` acepta `all` (predeterminado), un perfil o una lista separada por comas. `all` no se puede combinar con otros valores.
- El proyecto conserva los archivos de cada perfil elegido y elimina los de cada perfil no elegido. Los archivos compartidos (`AGENTS.md`, `skills/`, `.agents/`) siempre se conservan.
- El valor heredado `both` sigue funcionando como `all` y muestra una advertencia.
- `--platform codex` por sí solo ahora elimina `CLAUDE.md` y `GEMINI.md`. Use `--platform codex,claude,antigravity` para el resultado anterior.
- `adopt-project` y `migrate-project` también aceptan `hermes`. La lista elegida se registra en el `template-version.txt` de la raíz del proyecto como `platform=<lista>` (la ruta heredada `.claude/template-version.txt` también se acepta).

> **[Cambio Importante — 11-06-2026]**: `bash scripts/new-project.sh` y `.\scripts\new-project.ps1` han sido reemplazados por `bun scripts/new-project.ts` (ADR-0036). Actualice cualquier alias o tubería de CI en consecuencia.

Cada nuevo proyecto se genera a partir de la variante de plantilla seleccionada con `docs/context.md`, `AGENTS.md`, `agents/pm.md` y todos los archivos de configuración requeridos. La versión de la plantilla y la variante se registran en el `template-version.txt` de la raíz del proyecto, y el pie del `docs/<variant>.context.md` entregado lleva la misma procedencia (`Template-Version` / `Template-Variant`) para trazabilidad.

### 4. Moverse al nuevo proyecto e Iniciar el Kick-off del PM

**CRÍTICO**: Debe salir de su sesión de IA actual e iniciar una nueva dentro del directorio del proyecto recién creado. Si permanece en la raíz del espacio de trabajo, la IA no cargará la configuración específica del proyecto y omitirá la reunión de kick-off.

**Proporcione Contexto para Mejores Resultados**

El agente PM funciona mejor cuando proporciona un contexto claro:
1. **Objetivo del proyecto** - Qué está construyendo
2. **Sugerencia de equipo de agentes** (opcional) - Agentes especializados sugeridos
3. **Resultado esperado** - Plan de implementación, diseño, código

```bash
# 1. Salir de la sesión de IA actual (si se está ejecutando)
# 2. Moverse a la carpeta del proyecto recién creado
cd "nombre-de-mi-proyecto"

# 3. Iniciar una nueva sesión de IA para cargar el contexto del proyecto
claude
# o
agy
```

**Ejemplo: Construyendo un Juego de Tetris**

```
> "Construye un juego de Tetris en TypeScript. Configura un equipo de agentes
> especializados (game-design para mecánicas, game-logic para detección de colisiones, 
> graphics para renderizado, qa para pruebas) e inicia la reunión de kick-off 
> para crear un plan de implementación."
```

Esto le da al agente PM un contexto claro para:
- Entender sus requerimientos específicos
- Configurar el equipo de agentes adecuado (predeterminado o personalizado)
- Generar una agenda de kick-off enfocada
- Presentar un plan concreto para su aprobación

---

## Estructura del Repositorio

```
C:\git\ (raíz del workspace - este repo)
├── CONSTITUTION.md          # Estándar maestro - leer primero en cada sesión
├── AGENTS.md                # Índice de agentes compartido (dispatcher ligero) - todas las herramientas de IA
├── CLAUDE.md                # Comportamientos del workspace para Claude Code
├── GEMINI.md                # Comportamientos del workspace para Gemini CLI / Antigravity
├── CODEX.md                 # Comportamientos del workspace para Codex CLI / Desktop App
├── SECURITY.md              # Política estándar de reporte de vulnerabilidades de GitHub
├── CHANGELOG.md             # Historial de cambios a nivel de workspace
├── README.md                # Este archivo
├── README_ko.md             # Este archivo (Coreano)
├── memory/                  # Logs de memoria a nivel de workspace
├── agents/                  # Agentes especialistas a nivel de workspace
├── skills/                  # Habilidades reutilizables a nivel de workspace
├── tests/                   # Suites de pruebas de integración y unitarias
├── scripts/                 # Scripts principales de automatización y auditoría
├── .githooks/               # Git hooks para hacer cumplir políticas de PR y reglas
├── .claude/ .gemini/ .agents/ .codex/ .hermes/   # Directorios de plataforma de herramientas de IA (ajustes, espejos de skills, comandos slash)
├── Handbooks/               # Fuentes locales de los manuales de aprendizaje publicados
├── .trail/                  # Índice/caché del grafo de contexto del repo (Trail, ADR-0076)
├── schemas/                 # Esquemas JSON compartidos
├── tickets/                 # Tickets de decisiones de gobernanza
├── docs/                    # Documentación de gobernanza — manifiesto: docs/README.md
│   ├── governance/agents/   #   Referencias operativas del flujo de trabajo
│   └── standards/           #   Estándares (LLM Interaction Standard, ADR-0098)  # Referencias operativas de flujos de trabajo (destinos de punteros de AGENTS.md)
└── templates/               # Plantillas de proyectos de IA versionadas (co-develop, co-design, etc.)
    ├── common/              # Scripts, hooks y habilidades compartidas entre todas las variantes
    ├── co-develop/          # ✅ Estable — equipo de agentes para desarrollo completo de software
    ├── co-design/           # ✅ Estable — equipo de agentes especializado en diseño UI/UX
    ├── co-work/             # ✅ Estable — equipo de agentes para colaboración general y documentación
    ├── co-security/         # ✅ Estable — equipo de agentes para red team y modelado de amenazas
    ├── co-consult/          # ✅ Estable — equipo de agentes para consultoría estratégica y análisis (perfil de país KR incluido)
    ├── co-deck/             # ✅ Estable — equipo de agentes para producción de material de lectura y presentaciones
    ├── co-game/             # ✅ Estable — equipo de agentes para desarrollo de juegos en HTML5 Canvas
    ├── co-export/           # ✅ Stable — equipo de agentes para cumplimiento de comercio exterior (perfil de país KR incluido)
    ├── co-news/             # ✅ Stable — equipo de agentes para periodismo empresarial/financiero (perfil de país KR incluido)
    ├── co-abap/             # ✅ Estable — equipo de agentes para desarrollo SAP ABAP
    ├── co-hr/               # ✅ Stable — equipo de agentes para consultoría de RR. HH. y relaciones laborales (perfil de país KR incluido)
    ├── co-safety/           # ✅ Stable — equipo de agentes para plataforma de cumplimiento EHS/GxP (incluye perfil de país KR)
    ├── co-price/            # 🔶 Beta — simulador de gestión y consultoría de precios multi-industria (perfil de país KR incluido)
    ├── co-newbiz/           # 🔶 Beta — equipo de revisión de nuevos negocios con una aplicación web ejecutable (perfil de país KR incluido)
    ├── co-architect/        # 🔶 Beta — equipo de agentes para colaboración en estudios de arquitectura (perfil de país KR incluido)
    ├── co-learning/         # 🔶 Beta — equipo de agentes para flujo de trabajo de aprendizaje y evaluación (derivado de co-develop)
    └── co-utility/          # 🔶 Beta — equipo de agentes para aplicaciones de utilidad/herramienta independientes (adoption-only; doctrina del encargo QuickDL)
```

Cada subproyecto vive en su propio directorio y repositorio git:

```
C:\git\
├── mi-proyecto\              # Repo git independiente
│   ├── docs/context.md      # Conocimiento del proyecto (todas las herramientas de IA)
│   ├── AGENTS.md            # Índice de agentes
│   ├── CLAUDE.md            # Sobrescrituras de Claude Code a nivel de proyecto
│   └── GEMINI.md            # Sobrescrituras de Gemini a nivel de proyecto
└── otro-proyecto\           # Otro repo git independiente
```

> **Directorio `Projects/` (si está presente)**: algunos clones del workspace mantienen
> proyectos de ejemplo/referencia anidados en `Projects/<name>/` dentro del árbol de
> trabajo de este repo, únicamente por conveniencia local. Cada uno sigue siendo un
> repositorio git totalmente independiente (su propio `.git/`, remoto, historial)
> generado a partir de `templates/co-*/` — anidarlos aquí no los convierte en parte de
> *este* repo. Están fuera del alcance de las herramientas de este repo: los scripts,
> pruebas y auditorías a nivel de workspace no deben leer, escribir ni recorrer
> recursivamente `Projects/*` (por ejemplo, un `bun test` sin ámbito definido en la raíz
> del workspace recogería también la suite de pruebas de cada proyecto anidado — use
> comandos con ámbito definido a los directorios propios de este repo, como
> `bun run test` → `tests/`, en lugar de globs recursivos sin ámbito).

---

## Lista de Verificación de Inicio de Sesión

Cada sesión de IA comienza ejecutando esta lista de verificación (definida en `CONSTITUTION.md`):

0. `git config core.hooksPath .githooks`
1. Leer `CONSTITUTION.md` (estándar de este workspace)
2. Leer `docs/context.md` del proyecto (Omitir en la raíz del workspace — `CONSTITUTION.md` lo cubre.)
3. Leer `AGENTS.md` (índice de agentes compartido — dispatcher ligero; siga su tabla de punteros hacia las referencias de gobernanza)
4. Revisar `memory/MEMORY.md` para cambios recientes
5. Cargar habilidades desde `docs/context.md ## Session Start Skills` (Omitir en la raíz del workspace — `CONSTITUTION.md` lo cubre.)

> **Usuarios de Hermes Agent**: ejecute `hermes config set context_file_max_chars 100000` una vez (AGENTS.md excede el límite de contexto predeterminado de 20k) y agregue la raíz del proyecto a `skills.trusted_project_dirs` — véase ADR-0088/0090.

---

## Flujo de Trabajo Multi-Agente

Cada variante de plantilla en este workspace proporciona un **flujo de trabajo multi-agente y equipo de agentes** altamente optimizado y especializado para su propósito específico.

- **co-develop**: Un pipeline de gobernanza lineal de 6 fases para el desarrollo y verificación de software.
- **co-learning**: Flujo de trabajo de aprendizaje y evaluación — redacción de bancos de preguntas auditados contra sesgos, revisión del registro de remediación y operaciones de exámenes (beta; derivado de co-develop).
- **co-utility**: Flujo de trabajo para aplicaciones utilitarias independientes — apps multi-interfaz (web UI + shell de escritorio + CLI) que comparten un servicio central, con aislamiento de salida en tiempo de ejecución, i18n por matriz de configuraciones regionales y auditorías de seguridad de entradas externas (beta; doctrina derivada del proyecto QuickDL).
- **co-newbiz**: Un flujo de revisión de nuevos negocios (Green Field y Brown Field) con una cadena de 12 etapas con aprobación humana y una aplicación web, un servidor MCP y archivos Docker que un proyecto nuevo recibe una sola vez al crearse. Vea [`templates/co-newbiz/README.md`](templates/co-newbiz/README.md).
- **co-design**: Un flujo de trabajo nativo de diseño iterativo de 5 fases enfocado en el prototipado rápido y la validación continua del usuario.
- **co-work**: Un flujo de trabajo de colaboración asíncrona de 6 fases enfocado en la redacción paralela y la revisión continua de los stakeholders.
- **co-security**: Un flujo de trabajo de compromiso de seguridad de 6 fases que cubre operaciones de Red Team, modelado de amenazas y automatización de parches basada en Ansible.
- **co-consult**: Un flujo de trabajo de consultoría estratégica de 7 fases que cubre investigación, análisis, creación de entregables y entrega al cliente; las anclas de investigación específicas de la jurisdicción se incorporan mediante perfiles de país bajo docs/countries/ (perfil KR incluido)
- **co-deck**: Un flujo de trabajo de producción de material de lectura de 11 etapas, desde la investigación hasta el PDF listo para imprimir, con 5 puertas de aprobación.
- **co-game**: Un flujo de trabajo de desarrollo de juegos para juegos de HTML5 Canvas usando Vanilla TypeScript, con agentes especializados en diseño de juegos, géneros arcade/puzzle, arte visual, sonido, implementación del motor, depuración y pruebas.
- **co-export**: Un flujo de trabajo de cumplimiento de comercio exterior que cubre clasificación arancelaria (SA), control de exportaciones y cribado de sanciones, determinación de origen TLC, devolución de aranceles, coordinación logística, estrategia de entrada en mercados, seguimiento de regulaciones extranjeras y documentación comercial, con contenido de jurisdicción mediante perfiles de país bajo docs/countries/ (perfil KR incluido)
- **co-news**: Un flujo de trabajo de periodismo empresarial/financiero para reporteros de economía que cubren empresas cotizadas — investigación de disclosures financieros (DART vía k-dart bajo el perfil de país KR), investigación de derecho mercantil (k-law, perfil KR), verificación de hechos con libro de citas, reducción de marcas de IA y generación de infografías financieras. Las fuentes de datos y el derecho específicos de cada jurisdicción se incorporan mediante perfiles de país bajo docs/countries/
- **co-abap**: Un flujo de desarrollo SAP ABAP de 6 fases con orquestación dirigida por PM, seis analistas de módulos SAP (SD, MM, FI, CO, PP, LE), agentes de ejecución técnica y cadenas de QA automatizadas (SyntaxCheck → RunUnitTests → GetCodeCoverage → RunATCCheck)
- **co-hr**: Un flujo de consultoría de RR. HH. y relaciones laborales de 4 fases que cubre admisión del encargo, auditoría de cumplimiento de la legislación laboral de la jurisdicción objetivo (perfiles de país bajo docs/countries/ — perfil KR incluido), diseño de HRM/HRD y reestructuración organizativa/gestión del cambio, con integración de investigación regulatoria k-law/k-kosis (habilidades de alcance KR, adjuntas solo a proyectos con país KR) en un equipo de 12 agentes
- **co-safety**: Un flujo de trabajo EHS/GxP de 6 fases que cubre seguridad laboral coreana (OSHA-KR, SAPA), gestión de seguridad de procesos (PSM), calidad farmacéutica GxP (GMP/GLP/GDP/GCP/GVP), seguridad de dispositivos médicos (KGMP-MD, ISO 13485) y 15 dominios industriales (química, construcción, semiconductores, baterías, astilleros, siderurgia, etc.) con más de 40 agentes especializados; el contenido de jurisdicción se incorpora mediante perfiles de país bajo docs/countries/ (perfil KR incluido)
- **co-price**: Un flujo de trabajo simulador de gestión y consultoría de precios multi-industria que cubre estrategia de precios, estrategia financiera, auditoría CPA, inteligencia de mercado y dirección de encargos en un equipo de 15 agentes, con un perfil de país KR bajo docs/countries/
- **co-architect**: Un flujo de trabajo de colaboración para estudios de arquitectura que integra diseño (UI/UX, diseño de servicios, prototipado), investigación (análisis, contenido), coordinación de proyectos (planificación, adquisición) e ingeniería (modelado 3D en SketchUp, dibujo 2D en ZWCAD, revisión estructural/MEP) con un roster de 24 agentes en 5 equipos y 6 flujos nombrados (market-research, design-exploration, project-acquisition, design-delivery, permit-compliance, interior-execution); el contenido jurisdiccional se adjunta mediante perfiles de país en docs/countries/ (perfil KR incluido).

**💡 Cómo revisar los detalles del flujo de trabajo**
Las plantillas de agentes específicas y las fases de gobernanza se gestionan dentro de los documentos de cada proyecto generado. Después de crear un proyecto, revise:
1. `AGENTS.md`: El índice de agentes compartido (dispatcher ligero) — roster más una tabla de punteros hacia `docs/governance/agents/` (ADR-0090)
2. `docs/context.md`: El objetivo del proyecto y el contexto del flujo de trabajo para el inicio de la sesión.

---

## Variantes de Plantillas

Los nuevos proyectos se generan a partir de variantes de plantillas versionadas. Las plantillas están etiquetadas en git como `template-vX.Y.Z`.

| Variante | Estado | Descripción |
|---------|--------|-------------|
| `co-develop` | ✅ Estable | Flujo de desarrollo de software completo — PM, Arquitecto, Diseñador, Programador, Ejecutor de Pruebas, Monitor de Seguridad |
| `co-design` | ✅ Estable | Flujo de diseño UI/UX — PM, Líder de Diseño, Investigador de UX, Diseñador Visual, Ingeniero de Prototipos, Storyteller, Diseñador de Servicios, Experto en Tipografía |
| `co-work` | ✅ Estable | Flujo de colaboración general — PM, Analista, Redactor Técnico, Redactor de Contenido, Coordinador de Proyecto, Storyteller, Experto en MS365 |
| `co-security` | ✅ Estable | Flujo de compromiso de seguridad — PM, Líder de Red Team, Pentester, Modelador de Amenazas, Ingeniero de Parches, Redactor de Informes |
| `co-consult` | ✅ Estable | Flujo de consultoría estratégica — Líder de Compromiso, Analista de Estrategia, Experto en la Industria, Socio de Gestión del Cambio, Líder de Comunicaciones, Arquitecto de Soluciones, y más. Anclas de investigación de jurisdicción mediante perfiles de país (perfil KR incluido) |
| `co-deck` | ✅ Estable | Flujo de producción de material de lectura — PM, Versión, Investigación, Guion, Diseño, Construcción, Medición, Exportación |
| `co-game` | ✅ Estable | Flujo de desarrollo de juegos HTML5 Canvas — PM, Diseñador de Juegos, Diseñadores Arcade/Puzzle, Artista Visual, Diseñador de Sonido, Desarrollador de Juegos, Depurador de Juegos, Ejecutor de Pruebas, Monitor de Seguridad |
| `co-export` | ✅ Stable | Cumplimiento de comercio exterior — clasificación arancelaria, control de exportaciones y sanciones, origen TLC, devolución de aranceles, logística, entrada en mercados, seguimiento regulatorio, documentación comercial. Contenido de jurisdicción mediante perfiles de país (perfil KR incluido) |
| `co-news` | ✅ Stable | Periodismo empresarial/financiero — PM, Reportero, Verificador de Hechos, Analista Financiero, Investigador Legal, Editor de Estilo, Editor Visual. Datos de jurisdicción mediante perfiles de país (perfil KR incluido) |
| `co-abap` | ✅ Estable | Flujo de desarrollo SAP ABAP — PM, Arquitecto, Programador, Ejecutor de Pruebas, DBA, Admin DevOps, Investigadores SAP, Analistas de Módulos (SD, MM, FI, CO, PP, LE), Expertos Interface/Fiori/Form, Monitor de Seguridad |
| `co-hr` | ✅ Stable | Consultoría de RR. HH. y relaciones laborales — PM, Analista de Cumplimiento Laboral, Especialista en Relaciones Laborales, Oficial de Seguridad y Salud, Especialista en Adquisición de Talento, Analista de Compensación y Beneficios, Consultor de Gestión del Desempeño, Especialista en L&D, Consultor de Carrera y Sucesión, Consultor de Diseño Organizacional, Socio de Gestión del Cambio, Analista de Datos. Alcance del derecho laboral mediante perfiles de país (perfil KR incluido) |
| `co-safety` | ✅ Stable | Plataforma de cumplimiento EHS/GxP — PM/CSO, más de 40 agentes especializados (emergencia, cumplimiento, legal, formación, PSM, riesgo, auditoría, 15 dominios industriales y 5 dominios GxP), integración de investigación regulatoria k-law (alcance KR); contenido de jurisdicción mediante perfiles de país (perfil KR incluido) |
| `co-price` | 🔶 Beta | Simulador de gestión y consultoría de precios multi-industria — PM, Líder de Estrategia Financiera, Auditor CPA, Estratega de Precios, Analista de Inteligencia de Mercado, Director de Encargo; perfil de país KR incluido |
| `co-newbiz` | 🔶 Beta | Revisión de nuevos negocios — PM, cuatro líderes de dominio y especialistas, con una aplicación web ejecutable |
| `co-architect` | 🔶 Beta | Flujo de colaboración para estudios de arquitectura — 5 equipos (Diseño, Investigación, Coordinación de Proyectos, Ingeniería, Ingeniería de Plataforma) con 24 agentes que cubren diseño UI/UX, modelado 3D en SketchUp, dibujo 2D en ZWCAD, revisión estructural/MEP y 6 flujos nombrados, desde la investigación de mercado hasta la ejecución de interiores; perfil de país KR incluido |

### Selección de versión y variante

```bash
# Listar versiones de plantillas disponibles
bun scripts/list-template-versions.ts

# Usar la plantilla más reciente (predeterminado)
bun scripts/new-project.ts mi-proyecto

# Usar una versión específica
bun scripts/new-project.ts mi-proyecto --version 0.6.0

# Usar una variante específica
bun scripts/new-project.ts mi-proyecto --variant co-develop
```

### Validación de plantillas

Al modificar archivos de plantillas, ejecute el validador de ciclo de vida para detectar problemas estructurales:

```bash
bun scripts/validate-templates.ts
```

Verifica: completitud del frontmatter del agente, secciones requeridas (`## Meeting Participation`, `## Dispatch Protocol`), paridad del roster en AGENTS.md y advertencias de sincronización de archivos compartidos. También se ejecuta automáticamente vía pre-commit cuando se preparan archivos en `templates/`.

---

## Principios de Diseño

- **`docs/context.md` es la única fuente de verdad** para cada proyecto; todas las herramientas de IA lo comparten.
- **`CLAUDE.md` / `GEMINI.md` (a nivel de proyecto) contienen solo sobrescrituras específicas de la plataforma.**
- **Flujo de trabajo solo mediante PR** - todos los cambios llegan a `main` a través de un Pull Request. El push directo está bloqueado por `.githooks/pre-push`.
- **Conventional Commits** - `feat:` / `fix:` / `docs:` / `refactor:` / `chore:` / `test:` / `perf:` / `ci:` / `style:` / `revert:`
- **Scripts solo en TypeScript** - todos los archivos en `scripts/` son `.ts` ejecutados vía `bun` (ADR-0036). No hay pares `.sh/.ps1`.
- **Las Guías de Codificación son auditadas** - `audit.ts` falla la compilación si falta `## Coding Guidelines` en `docs/context.md`.
- **Andamiaje Seguridad-Primero** - Los proyectos están equipados automáticamente con detección de secretos (`.gitleaks.toml`), `SECURITY.md` y hooks de pre-commit seguros para evitar fugas de credenciales.

---

## 📚 Recursos de Aprendizaje (Learning Resources)

¿Nuevo en este espacio de trabajo? Comienza con el curso introductorio para principiantes:

**[Claude Code and Multi-Agent Harness](https://5throck.github.io/intro-to-ai-harness/)**

Una guía práctica y aplicada para principiantes en IA y usuarios de Claude Desktop App (macOS, Windows, Linux). 13 capítulos en 4 partes — fundamentos, dos proyectos prácticos (co-consult, co-deck), creación de agentes/skills/equipos personalizados y automatización de flujos de trabajo — cada uno con ejercicios paso a paso.

Para profesionales que buscan profundizar más, también está disponible un manual educativo completo:

**[Manual de Multi-Agent Harness Engineering](https://5throck.github.io/multi-agent-harness-handbook/)**

Este manual es un programa intensivo de 2 días que cubre:
- **Día 1 — Usuarios Generales**: Conceptos fundamentales de IA, principios de Vibe Coding vs. Harness Engineering, salvaguardas, modelos de permisos y operaciones básicas multi-agente.
- **Día 2 — Profesionales de TI**: Arquitectura detallada (jerarquía SSOT L0→L1→L2), estrategias de despliegue empresarial, ingeniería de variantes personalizadas (Fase A/B) y proyectos finales integrales.

Todos los conceptos se demuestran en el conjunto de plataformas soportadas — 7 superficies en 5 directorios de plataforma (Claude Code CLI + Claude Desktop App, Gemini CLI, Antigravity, Codex CLI + Codex Desktop y Hermes Agent; véase CONSTITUTION.md §11).

---

## Contribuciones

Este es un **repositorio público**. Las contribuciones son bienvenidas a través de pull requests.

1. Crea una rama desde `main` usando la convención de nomenclatura: `feat/<slug>`, `fix/<slug>`, o `docs/<slug>`
2. Todos los PR deben pasar `bun scripts/audit.ts`
3. Agrega una entrada en `CHANGELOG.md` bajo `[Unreleased]` antes de fusionar
4. Sigue `CONSTITUTION.md §8 - Coding Behavior Guidelines`
5. Se requiere al menos **1 revisión aprobada** antes de fusionar

---

## Estadísticas opcionales de uso de proyectos

Prevemos que los usuarios puedan compartir estadísticas semanales de uso de los proyectos creados con estas plantillas, incluidos los que se creen desde clones independientes. Las estadísticas agregadas ayudarán a mejorar las plantillas, las habilidades y los agentes.

La recopilación y el envío estarán desactivados de forma predeterminada. Los participantes podrán revisar el resumen local antes de compartirlo. Los informes podrán incluir los recuentos de uso de habilidades y agentes, de tareas completadas y de reintentos, así como los totales medidos de tiempo o tokens. Los informes excluyen las instrucciones de entrada, el código fuente, las rutas de archivos y las URL de repositorios remotos de Git.

---

## Licencia

AGPL-3.0 - ver [LICENSE](LICENSE)

---

*Mantenido por [@5throck](https://github.com/5throck) · Última Actualización: 2026-12-20*
