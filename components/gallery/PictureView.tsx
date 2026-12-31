// A moving picture (shared/movingPicture.ts) in the app and on the teacher page.
import { useId, useLayoutEffect, useRef } from 'react';
import { drawPicture, showLarge, type Player } from '../../runtime/movingPicture';
import type { MovingPicture } from '../../shared/movingPicture';
import './picture.css';

/** With a player it moves by itself, and `start` keeps pictures beside each other out of step. Without one, one turns it by its wheel. */
export const PictureView = ({ picture, name, player, start = 0 }: { picture: MovingPicture; name: string; player?: Player; start?: number }) => {
  const box = useRef<SVGSVGElement>(null);
  const key = useId().replace(/\W/g, '');
  useLayoutEffect(() => {
    const svg = box.current!;
    if (!player) return showLarge(svg, picture, key, name);
    const { wheel: _wheel, ...still } = picture;
    drawPicture(svg, still, key);
    player.add(svg, still, start);
    return () => player.remove(svg);
  }, [picture, player]);
  return <svg ref={box} className="moving-picture" role={player ? 'img' : 'group'} aria-label={name} />;
};
