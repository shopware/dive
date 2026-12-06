import { Color } from 'three/webgpu';
import { AmbientLightComponent } from '../ambient/AmbientLightComponent.ts';
import { DirectionalLightComponent } from '../directional/DirectionalLightComponent.ts';
import { HemisphereLightComponent } from '../hemi/HemisphereLightComponent.ts';
import { PointLightComponent } from '../point/PointLightComponent.ts';
import { DIVELightComponent } from '../LightComponent.ts';
import { DIVENode } from '../../../engine/node/Node.ts';
import { PRODUCT_LAYER_MASK } from '../../../constants/VisibilityLayerMask.ts';

/**
 * Every light, so the contract of the abstract base is checked against each one
 * rather than against a stand-in. `factor` is the multiplier the concrete
 * component passes up, which is what keeps a multi-light node in balance.
 */
const lights = [
    {
        name: 'ambient',
        make: () => new AmbientLightComponent(),
        factor: 1,
        shadow: false,
    },
    {
        name: 'point',
        make: () => new PointLightComponent(),
        factor: 1,
        shadow: true,
    },
    {
        name: 'hemisphere',
        make: () => new HemisphereLightComponent(),
        factor: 2,
        shadow: false,
    },
    {
        name: 'directional',
        make: () => new DirectionalLightComponent(),
        factor: 3,
        shadow: true,
    },
];

describe('dive/light/DIVELightComponent', () => {
    lights.forEach(({ name, make, factor, shadow }) => {
        describe(name, () => {
            it('should be a light component', () => {
                const component = make();

                expect(component).toBeInstanceOf(DIVELightComponent);
                expect(component.isDIVELightComponent).toBe(true);
                expect(component.isDIVEComponent).toBe(true);
            });

            it('should own its light on the product layer', () => {
                const component = make();

                expect(component.contributions).toContain(component.light);
                expect(component.light.layers.mask).toBe(PRODUCT_LAYER_MASK);
            });

            it('should put its light into the node', () => {
                /**
                 * the light has to be in the graph to illuminate anything, but
                 * the component holding it does not
                 */
                const node = new DIVENode();
                const component = node.addComponent(make());

                expect(node.children).toContain(component.light);
            });

            it('should give a clone its own light', () => {
                const source = make();

                const copy = source.clone();

                /**
                 * toContain, not toEqual: a point light also contributes its
                 * editor handle
                 */
                expect(copy.contributions).toContain(copy.light);
                expect(copy.light).not.toBe(source.light);
            });

            it('should scale intensity by its factor', () => {
                const component = make();

                component.setIntensity(2);

                expect(component.light.intensity).toBe(2 * factor);
            });

            it('should start out at the intensity its factor implies', () => {
                /**
                 * the constructor hands three a value directly, so a factor that
                 * disagreed with it would make the first setIntensity jump
                 */
                expect(make().light.intensity).toBe(factor);
            });

            it('should set the colour', () => {
                const component = make();
                const color = new Color(0xff0000);

                component.setColor(color);

                expect(component.light.color).toBe(color);
            });

            it('should toggle the light', () => {
                const component = make();

                component.setEnabled(false);
                expect(component.light.visible).toBe(false);

                component.setEnabled(true);
                expect(component.light.visible).toBe(true);
            });

            it('should release its light on dispose', () => {
                const component = make();
                const dispose = vi.spyOn(component.light, 'dispose');

                component.dispose();

                expect(dispose).toHaveBeenCalled();
            });

            it('should carry its settings along to a clone', () => {
                const source = make();
                source.setColor(new Color(0xff8800));
                source.setIntensity(0.5);
                source.setEnabled(false);

                const copy = source.clone();

                expect(copy.light.color.getHexString()).toBe('ff8800');
                // the factor is applied once, not twice
                expect(copy.light.intensity).toBeCloseTo(0.5 * factor);
                expect(copy.light.visible).toBe(false);
            });

            it('should give a clone its own colour instance', () => {
                const source = make();
                source.setColor(new Color(0xff0000));

                const copy = source.clone();
                copy.setColor(new Color(0x00ff00));

                expect(source.light.color.getHexString()).toBe('ff0000');
            });

            it('should carry the light position along to a clone', () => {
                /**
                 * position is direction for a hemisphere or a directional light,
                 * and unused for the others, so copying it is right either way
                 */
                const source = make();
                source.light.position.set(1, 2, 3);

                expect(source.clone().light.position.toArray()).toEqual([
                    1, 2, 3,
                ]);
            });

            it('should be findable through the abstract base', () => {
                /**
                 * what lets the state layer apply colour or intensity without
                 * knowing which kind of light a node carries
                 */
                const node = new DIVENode();
                const component = node.addComponent(make());

                expect(node.getComponent(DIVELightComponent)).toBe(component);
            });

            it('should be constructible with no arguments', () => {
                // Object3D.clone() calls new this.constructor()
                expect(() => make().clone()).not.toThrow();
            });

            if (shadow) {
                it('should render one shadow map per frame for every view', () => {
                    const component = make();
                    const lightShadow = (component.light as any).shadow;

                    // fixed, or three hands it the layers of the first camera
                    expect(lightShadow.camera.layers.mask).toBe(
                        PRODUCT_LAYER_MASK,
                    );
                    expect(lightShadow.autoUpdate).toBe(false);
                    expect(lightShadow.needsUpdate).toBe(true);
                    expect(component.tickEnabled).toBe(true);

                    lightShadow.needsUpdate = false;
                    component.tick();

                    expect(lightShadow.needsUpdate).toBe(true);
                });
            } else {
                it('should have nothing to do per frame', () => {
                    const component = make();

                    expect(component.tickEnabled).toBe(false);
                    expect(() => component.tick()).not.toThrow();
                });
            }
        });
    });
});
