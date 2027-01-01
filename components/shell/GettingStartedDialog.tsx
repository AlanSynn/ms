import React, { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, FolderOpen, PersonStanding, Users } from 'lucide-react';
import type { BrowserRecoveryCandidate } from '../../hooks/useColdAutosaveRecovery';
import { BrowserRecoveryAction } from './BrowserRecoveryAction';
import { ClassSlot } from '../classSpace/ClassSpaceSlot';
import { ahead } from '../../runtime/onDemand';
import { part } from '../ui/part';
import type { ProjectState } from '../../types';
import { unpaintedStarter } from '../../utils/artworkTargets';
import { guideProject } from '../../runtime/guideProject';
import { type ClassroomLessonId, createSampleProject } from '../../utils/project';
import { ProjectPicture, type PictureCode } from './ProjectPicture';

export type GuidedLessonTile = {
    id: string;
    label: string;
    outcome: string;
    changeCue: string;
    buildCue: string;
    actionLabel: string;
    sensemaking?: {
        directTranslation?: string;
        tryThis?: string;
        expectedAnswer?: string;
        evidenceCue?: string;
        clipSlot?: 'generated-loop' | 'local-asset' | 'optional-url';
    };
};

/** The first download has no code that draws parts. A card gets its mechanism a moment later. */
const pictureCode = ahead(() => import('../../utils/mechanismPicture'));
const PeopleGrid = part(async () => (await import('./PeopleGrid')).PeopleGrid, { waiting: () => <div className="people-grid" aria-busy="true" /> });

type Page = 'starters' | 'guides' | 'people';
const TITLES: Record<Page, string> = { starters: 'Start.', guides: 'Pick a project.', people: 'Pick a person.' };

/** What a link names, offered beside the browser backup that kept it from opening by itself. */
export type LinkedStart = { label: string; outcome: string; lesson?: string; person?: ProjectState };

export const GettingStartedDialog = ({ guidedLessons, startsWith = 'starters', linkedStart, hideForSession, onLesson, onSample, onOpenProject, recoveryCandidate, onRecover, status, onHideForSessionChange, onClose }: {
    guidedLessons: readonly GuidedLessonTile[];
    /** The page it shows first: the guides for scripts/first-screen.tsx, the people for a `?person` link. */
    startsWith?: Page;
    linkedStart?: LinkedStart;
    hideForSession: boolean;
    onLesson: (lessonId: string, preparedProject?: ProjectState) => void;
    /** Starts with the plain starter rig or, with a person, with them. */
    onSample: (project: ProjectState, person?: boolean) => void;
    onOpenProject: () => void;
    recoveryCandidate?: BrowserRecoveryCandidate;
    onRecover: () => void;
    status?: string;
    onHideForSessionChange: (hidden: boolean) => void;
    onClose: () => void;
}) => {
    const dialogRef = useRef<HTMLElement>(null);
    const returnFocus = useRef(typeof document === 'undefined' ? null : document.activeElement);
    const [page, setPage] = useState(startsWith);
    const showGuided = page === 'guides';
    const [previewProjects, setPreviewProjects] = useState<Record<string, ProjectState | null>>({});
    const [draw, setDraw] = useState<PictureCode>();
    const starterRigPreview = useMemo(() => ({ ...unpaintedStarter(createSampleProject()), paths: {}, selectedPartId: undefined }), []);
    useLayoutEffect(() => { dialogRef.current?.focus(); }, [page]);
    useEffect(() => () => {
        queueMicrotask(() => {
            const previous = returnFocus.current;
            if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected) previous.focus();
            else document.querySelector<HTMLElement>('[data-testid="workflow-stage-project"]')?.focus();
        });
    }, []);
    useEffect(() => {
        if (!showGuided) return;
        let cancelled = false;
        // Without the file a card shows the character or the object, and its path.
        pictureCode().then(code => { if (!cancelled) setDraw(code); }, () => undefined);
        let index = 0;
        let idleHandle = 0;
        let timeoutHandle = 0;
        const host = window as typeof window & {
            requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
            cancelIdleCallback?: (handle: number) => void;
        };
        const buildNext = () => {
            if (cancelled || index >= guidedLessons.length) return;
            const lesson = guidedLessons[index++];
            guideProject(lesson.id as ClassroomLessonId).catch(() => null).then(prepared => {
                if (cancelled) return;
                startTransition(() => setPreviewProjects(current => ({
                    ...current,
                    [lesson.id]: prepared
                })));
                scheduleNext();
            });
        };
        const scheduleNext = () => {
            if (cancelled || index >= guidedLessons.length) return;
            if (host.requestIdleCallback) {
                idleHandle = host.requestIdleCallback(buildNext, { timeout: 1_500 });
            } else {
                timeoutHandle = window.setTimeout(buildNext, 160);
            }
        };
        timeoutHandle = window.setTimeout(scheduleNext, 250);
        return () => {
            cancelled = true;
            if (idleHandle) host.cancelIdleCallback?.(idleHandle);
            if (timeoutHandle) window.clearTimeout(timeoutHandle);
        };
    }, [guidedLessons, showGuided]);
    const trapDialogFocus = (event: React.KeyboardEvent) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
            return;
        }
        if (event.key !== 'Tab') return;
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusables = Array.from(dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter((element): element is HTMLElement => element instanceof HTMLElement && element.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables.at(-1)!;
        const active = document.activeElement;
        if (!dialog.contains(active)) {
            event.preventDefault();
            first.focus();
        } else if (event.shiftKey && (active === first || active === dialog)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && active === last) {
            event.preventDefault();
            first.focus();
        }
    };

    const message = status && <div className="text-sm" role="status" data-testid="entry-file-status" data-capture-mask>{status}</div>;

    return <div className="modal-backdrop starter-backdrop" role="presentation">
        <section ref={dialogRef} className={`modal-sheet getting-started-dialog animate-rise ${page === 'starters' ? '' : 'wide'}`} role="dialog" aria-modal="true" aria-labelledby="getting-started-title" data-testid="getting-started-dialog" tabIndex={-1} onKeyDown={trapDialogFocus}>
            <div className="getting-started-head">
                <h2 id="getting-started-title">{TITLES[page]}</h2>
                <button type="button" className="btn-secondary" data-testid="getting-started-close" onClick={page === 'starters' ? onClose : () => setPage('starters')}>{page === 'starters' ? 'Close' : 'Starters'}</button>
            </div>
            {page !== 'starters' && message}
            {page === 'people' ? <PeopleGrid onPick={(project, person) => onSample(project, Boolean(person))} />
            : showGuided ? <div className="guided-project-library" data-testid="guided-project-library">
                {guidedLessons.map(lesson => <button key={lesson.id} type="button" className="template-tile primary guided-project-card" data-testid={`guided-project-card-${lesson.id}`} aria-label={`${lesson.actionLabel}: ${lesson.outcome}`} data-change-cue={lesson.changeCue} data-build-cue={lesson.buildCue} data-direct-translation={lesson.sensemaking?.directTranslation ?? ''} data-evidence-cue={lesson.sensemaking?.evidenceCue ?? ''} data-expected-answer={lesson.sensemaking?.expectedAnswer ?? ''} data-clip-slot={lesson.sensemaking?.clipSlot ?? ''} onClick={() => onLesson(lesson.id, previewProjects[lesson.id] ?? undefined)}>
                    <ProjectPicture lessonId={lesson.id} project={previewProjects[lesson.id]} draw={draw} />
                    <strong>{lesson.outcome}</strong>
                    <span className="guided-card-cues" aria-hidden="true">
                        <span><em>Change</em> {lesson.changeCue}</span>
                        <span><em>Build</em> {lesson.buildCue}</span>
                    </span>
                    <b>Open <ArrowRight size={16} aria-hidden="true"/></b>
                </button>)}
            </div> : <>
                {linkedStart && <div className="getting-started-linked" data-testid="getting-started-linked-lesson">
                    <button type="button" className="btn-secondary browser-recovery-action" data-testid="getting-started-start-lesson" onClick={() => linkedStart.person ? onSample(linkedStart.person, true) : onLesson(linkedStart.lesson!)}>
                        <ArrowRight size={16} aria-hidden="true" />
                        <span><strong>Start {linkedStart.label}</strong><small>{linkedStart.outcome}</small></span>
                    </button>
                    {recoveryCandidate && <BrowserRecoveryAction candidate={recoveryCandidate} onRecover={onRecover} />}
                </div>}
                <div className="template-gallery" data-testid="getting-started-gallery">
                    <button type="button" className="template-tile primary" data-testid="getting-started-card-guided" aria-label="Open Guide" onClick={() => setPage('guides')}>
                        <span className="template-icon-slot guide-preview-slot" data-testid="getting-started-guide-preview">
                            <ProjectPicture lessonId="starter-rig" project={starterRigPreview} />
                        </span>
                        <strong>Guide</strong>
                        <b>Open <ArrowRight size={16} aria-hidden="true"/></b>
                    </button>
                    <button type="button" className="template-tile primary" data-testid="getting-started-card-humanoid" aria-label="Open starter rig" onClick={() => setPage('people')}>
                        <span className="template-icon-slot"><PersonStanding size={18} aria-hidden="true"/></span>
                        <strong>Starter rig</strong>
                        <b>Open <ArrowRight size={16} aria-hidden="true"/></b>
                    </button>
                </div>
                <button type="button" className="getting-started-open-project"
                    data-testid="getting-started-open-project" aria-label="Open Project" onClick={onOpenProject}>
                    <FolderOpen size={28} aria-hidden="true" />
                    <span><strong>Open Project</strong><small>Open a project file you saved.</small></span>
                    <span className="open-project-choose" aria-hidden="true">Choose file</span>
                </button>
                {message}
                <div className="getting-started-foot">
                    <div className="getting-started-file-actions" data-testid="getting-started-file-actions">
                        {__MOTIONCRAFT_CLASS_SPACE__ && <ClassSlot name="entry"><button type="button" className="btn-secondary" disabled><Users size={16} aria-hidden="true" /> Group card</button></ClassSlot>}
                        {recoveryCandidate && !linkedStart && <BrowserRecoveryAction candidate={recoveryCandidate} onRecover={onRecover} />}
                    </div>
                    <label className="flex items-center gap-2 text-sm font-bold text-slate-600" data-testid="getting-started-hide-session">
                        <input type="checkbox" checked={hideForSession} onChange={event => onHideForSessionChange(event.currentTarget.checked)}/>
                        Don&apos;t show again this session
                    </label>
                </div>
            </>}
        </section>
    </div>;
};
