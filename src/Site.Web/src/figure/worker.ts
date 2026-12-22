// Works the shapes out on a thread of its own, so scrolling never waits for one.
import { makeShape, type Cloud, type Drawn } from './shapes';

export interface Order { face: Cloud; names: Drawn[] }
onmessage = ({ data: { face, names } }: MessageEvent<Order>) => {
    for (const name of names) {
        const cloud = makeShape(name, face);
        postMessage([name, cloud], { transfer: name === 'face' ? [] : [cloud.place.buffer, cloud.normal.buffer] });
    }
};
