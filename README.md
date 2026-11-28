# @oim/plugin-penpot

Plugin exportador de **Penpot** a archivos interactivos `.oim.png` (y prototipos `.ovm`) del ecosistema OIM. Es el único plugin de diseño disponible actualmente (los conectores de Figma y Framer aún no están disponibles).

## Requisitos

- Node.js y **pnpm** exclusivamente.

## Comandos

```bash
pnpm --filter @oim/plugin-penpot dev        # Servidor local en el puerto 5190
pnpm --filter @oim/plugin-penpot build      # tsc --noEmit + build UI/plugin + prepare-pages
pnpm --filter @oim/plugin-penpot typecheck  # tsc --noEmit
pnpm --filter @oim/plugin-penpot test       # Vitest
```
