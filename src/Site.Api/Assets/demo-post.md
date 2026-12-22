Sample post for the demo. The sky on the homepage is not a video or a texture. It is worked out in your browser, from a star catalogue and the clock.

## Where is a star right now?

A star's place in the catalogue never changes in any way you would notice. What changes is which way Pretoria is facing. That is one number, the *local sidereal time*:

```js
export function siderealTime(ms, lon = 28.2293) {
    const days = ms / 86400000 - 10957.5;
    const degrees = 280.46061837 + 360.98564736629 * days + lon;
    return ((degrees % 360) + 360) % 360;
}
```

Turn the catalogue by that angle, tilt it by the latitude, and every star lands where it should be.

## Why everything turns around one spot

In the southern hemisphere the sky turns around a point with no bright star in it. From Pretoria it sits 25.7 degrees above the southern horizon.

> That point hangs in the open above my name, and every star draws its circle around it.

## Checking it

| Object | This site | NASA Horizons |
| --- | --- | --- |
| Saturn, altitude | 56.4° | 56.4° |
| Venus, altitude | −49.1° | −48.9° |

Close enough to go outside and check. The [flight radar](/radar/) works on the same sky.
