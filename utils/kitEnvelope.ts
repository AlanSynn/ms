/**
 * The fields that say which kit a definition is, which kit format it is written in, and its hole
 * spacing, which scales the whole build. The startup bundle checks only these (a project's kit on
 * load and on Build with); the kit reader, kitDefinition.parseKitDefinition, checks every field
 * wherever a kit is opened from a file, the device list or a class save, measured, or built.
 * Pure data and pure functions only.
 */
export const KIT_FORMAT = 'motioncraft-kit' as const;
export const KIT_VERSION = 1 as const;
export const KIT_ID_LENGTH = 64;
export const KIT_REVISION_RANGE = { min: 1, max: 1_000_000 } as const;
export const KIT_PITCH_RANGE_MM = { min: 5, max: 50 } as const;

const KIT_ID = /^[a-z0-9][a-z0-9-]*$/;

export const kitNotKitFix = 'Fix: this is not a MotionCraft kit';
export const kitNewerFix = 'Fix: this kit was made by a newer MotionCraft';

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** Why a hole spacing cannot be used; a kit with none yet (DazzLinks before its ruler) is not a kit. */
export const kitPitchError = (value: unknown): string | undefined => {
    if (value === 0) return 'Fix: measure the hole spacing';
    return typeof value === 'number' && Number.isFinite(value) && value >= KIT_PITCH_RANGE_MM.min && value <= KIT_PITCH_RANGE_MM.max
        ? undefined
        : `Fix: hole spacing must be ${KIT_PITCH_RANGE_MM.min}–${KIT_PITCH_RANGE_MM.max} mm`;
};

/** Why a value cannot be a kit this app reads, judged by its format, version, id, revision and hole spacing alone. */
export const kitEnvelopeError = (value: unknown): string | undefined => {
    if (!isRecord(value)) return kitNotKitFix;
    const kit = value;
    if (kit.format !== KIT_FORMAT) return kitNotKitFix;
    if (typeof kit.version === 'number' && Number.isInteger(kit.version) && kit.version > KIT_VERSION) return kitNewerFix;
    if (kit.version !== KIT_VERSION) return kitNotKitFix;
    if (typeof kit.id !== 'string' || kit.id.length > KIT_ID_LENGTH || !KIT_ID.test(kit.id)) return 'Fix: kit id is not valid';
    const revision = kit.revision;
    if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < KIT_REVISION_RANGE.min || revision > KIT_REVISION_RANGE.max) {
        return 'Fix: kit revision is not valid';
    }
    return isRecord(kit.holes) ? kitPitchError(kit.holes.pitchMm) : 'Fix: holes is missing';
};
