import type { FabricationRecipe, ProjectState } from '../types';
import { boardToScene, sceneBoundsForSheet, sceneToSvg } from './coordinates';
import {
    fabricationBoardColumnLabel,
    fabricationBoardCoordinateCallout,
    fabricationBoardRowLabel
} from './fabricationContract';
import { isBoardFixedCoordRole, referenceRecipeForType } from './mechanismReference';
import { svgNumber } from './numberFormat';
import { sampledCamProfileScale } from './kinematics';

const camProfilePathD = (samples: number[] | undefined, x: number, y: number, radius: number) => {
    if (!samples?.length) return '';
    const points = Array.from({ length: 48 }, (_, index) => {
        const angle = (index / 48) * Math.PI * 2;
        const rr = radius * sampledCamProfileScale(angle, samples);
        return `${svgNumber(x + Math.cos(angle) * rr)} ${svgNumber(y + Math.sin(angle) * rr)}`;
    });
    return `M ${points.join(' L ')} Z`;
};

const camProfileEntries = (recipes: FabricationRecipe[]) =>
    recipes.flatMap(recipe => recipe.type === 'cam' && recipe.camProfileSamples?.length
        ? [{ id: recipe.mechanismId, samples: recipe.camProfileSamples }]
        : []);

const isBoardBuildRole = (role: string | undefined) =>
    Boolean(role && isBoardFixedCoordRole(role));

const buildCoordinateEntries = (recipes: FabricationRecipe[]) => {
    const seen = new Set<string>();
    return recipes.flatMap(recipe => [
        { coord: recipe.boardCoordinate, recipe },
        ...recipe.assemblySteps.flatMap(step => (step.coords ?? [])
            .map((coord, index) => ({ coord, role: step.coordRoles?.[index], recipe }))
            .filter(item => isBoardBuildRole(item.role)))
    ]).filter(item => {
        if (!/^[A-O](?:[1-9]|1[0-5])$/.test(item.coord)) return false;
        const key = `${item.recipe.mechanismId}:${item.coord}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
};

export const makeBlueprintSvg = (project: ProjectState, recipes: FabricationRecipe[]) => {
    const kit = project.settings.physicalKit;
    const bounds = sceneBoundsForSheet(kit);
    const esc = (value: unknown) => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch] ?? ch));
    const label = (value: unknown, max = 24) => {
        const text = String(value);
        return esc(text.length > max ? `${text.slice(0, max - 1)}…` : text);
    };
    const requiredParts = Array.from(recipes.flatMap(recipe => recipe.requiredParts).reduce((map, part) => {
        map.set(part.name, (map.get(part.name) ?? 0) + part.quantity);
        return map;
    }, new Map<string, number>()).entries());
    const camProfiles = camProfileEntries(recipes);
    const buildCoordinates = buildCoordinateEntries(recipes);
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 680" width="900" height="680" data-blueprint-source="fabrication-contract">`;
    svg += `<metadata>${esc(JSON.stringify({ project: project.metadata.name, profile: kit.profileKey, gridPitchMm: kit.gridPitchMm, mechanisms: recipes.map(r => r.mechanismId), camProfiles: recipes.filter(r => r.type === 'cam').map(r => ({ id: r.mechanismId, samples: r.camProfileSamples ?? [] })) }))}</metadata>`;
    svg += `<rect width="900" height="680" fill="#f8fafc"/>`;
    svg += `<style><![CDATA[text{font-family:Manrope,Inter,Arial,sans-serif}.caps{font-size:11px;font-weight:900;letter-spacing:.14em;fill:#64748b}.body{font-size:11px;font-weight:800;fill:#1f2937}.muted{fill:#64748b}.chip{fill:#eef2ff;stroke:#c4b5fd;stroke-width:1}.sheet{fill:#fff;stroke:#0f172a;stroke-width:1.5}.hole{fill:#cbd5e1}.anchor{fill:#ef4444;stroke:#fff;stroke-width:2.5}.callout{fill:#fff7ed;stroke:#fed7aa;stroke-width:1.1}]]></style>`;
    const sheet = { x: 450 + bounds.x, y: 340 - bounds.y - bounds.height, width: bounds.width, height: bounds.height };
    svg += `<rect x="${svgNumber(sheet.x)}" y="${svgNumber(sheet.y)}" width="${svgNumber(sheet.width)}" height="${svgNumber(sheet.height)}" class="sheet"/>`;
    for (let c = 0; c < kit.boardCells; c += 1) {
        for (let r = 0; r < kit.boardCells; r += 1) {
            const recipe = recipes.find(item => item.board.valid !== false && item.board.col === c && item.board.row === r);
            const coord = `${fabricationBoardColumnLabel(c)}${r + 1}`;
            const buildSpot = buildCoordinates.find(item => item.coord === coord);
            const { x, y } = sceneToSvg(boardToScene(c, r, kit));
            if (r === 0) svg += `<text x="${svgNumber(x)}" y="${svgNumber(y - 16)}" font-size="8" font-weight="900" text-anchor="middle" fill="#64748b">${esc(fabricationBoardColumnLabel(c))}</text>`;
            if (c === 0) svg += `<text x="${svgNumber(x - 16)}" y="${svgNumber(y + 3)}" font-size="8" font-weight="900" text-anchor="end" fill="#64748b">${esc(fabricationBoardRowLabel(r))}</text>`;
            svg += `<circle cx="${svgNumber(x)}" cy="${svgNumber(y)}" r="${recipe || buildSpot ? 5 : 2}" class="${recipe || buildSpot ? 'anchor' : 'hole'}" ${buildSpot ? `data-blueprint-board-coordinate="${esc(coord)}"` : ''}/>`;
            if (recipe) {
                const boardCallout = fabricationBoardCoordinateCallout(recipe.boardCoordinate, recipe.board);
                const title = `${referenceRecipeForType(recipe.type).title} · ${boardCallout}`;
                svg += `<g data-recipe-anchor="${esc(recipe.mechanismId)}" data-board-callout="${esc(boardCallout)}"><rect x="${svgNumber(Math.min(742, x + 9))}" y="${svgNumber(y - 19)}" width="132" height="24" rx="12" class="callout"/><text x="${svgNumber(Math.min(750, x + 17))}" y="${svgNumber(y - 3)}" class="body">${label(title, 22)}</text></g>`;
            }
        }
    }
    svg += `<text x="30" y="54" class="caps">KIT PARTS</text>`;
    (requiredParts.length ? requiredParts.slice(0, 14) : [['No mechanism module', 0] as [string, number]]).forEach(([name, quantity], index) => {
        const y = 82 + index * 30;
        svg += `<rect x="28" y="${svgNumber(y - 17)}" width="178" height="23" rx="11.5" class="chip"/>`;
        svg += `<text x="42" y="${svgNumber(y - 1)}" class="body">${label(name, 18)}${quantity ? ` × ${quantity}` : ''}</text>`;
    });
    camProfiles.slice(0, 5).forEach((entry, index) => {
        const cy = 154 + index * 54;
        svg += `<g data-blueprint-cam-profile="${esc(entry.samples.join(','))}" data-blueprint-cam-profile-id="${esc(entry.id)}" data-cam-profile="${esc(entry.samples.join(','))}"><path d="${camProfilePathD(entry.samples, 295, cy, 26)}" fill="#fed7aa" stroke="#ea580c" stroke-width="3"/><circle cx="295" cy="${svgNumber(cy)}" r="7" fill="#fff" stroke="#334155" stroke-width="2"/><text x="338" y="${svgNumber(cy + 5)}" class="body">${label(`Edited cam disk ${index + 1}`, 20)}</text></g>`;
    });
    svg += `</svg>`;
    return svg;
};
