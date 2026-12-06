import { EngineGateway } from '../EngineGateway.ts';
import { EntityRegistry } from '../EntityRegistry.ts';
import { watchEntity } from '../helpers/watchEntity/watchEntity.ts';
import { readCameraTarget } from '../helpers/cameraTarget/cameraTarget.ts';
import { GroupLinksComponent } from '../components/grouplinks/GroupLinksComponent.ts';
import {
    detachTransformControls,
    disposeComponents,
    AmbientLightComponent,
    BoxColliderComponent,
    PRODUCT_LAYER_MASK,
    PROXY_LAYER_MASK,
    BoundingBoxComponent,
    DirectionalLightComponent,
    DIVEImageBasedLightDefaultSettings,
    DIVELightComponent,
    DIVENode,
    DIVERaycaster,
    DIVERoot,
    DIVEScene,
    DIVEGeometryType,
    HemisphereLightComponent,
    MultiLineComponent,
    MeshComponent,
    MeshColliderComponent,
    PerspectiveCameraComponent,
    PointLightComponent,
    PrimitiveComponent,
    SphereColliderComponent,
    SpriteComponent,
    type DIVE,
} from '@shopware-ag/dive';
import lightBulbUrl from '../../../../../assets/svg/light-bulb.svg?url';
import { type State } from '../State.ts';
import { type DIVESceneObject } from '@shopware-ag/dive';
import { textureResourceCache } from '../../../../engine/resource/texture/TextureResource.ts';
import { imageResourceCache } from '../../../../engine/resource/image/ImageResource.ts';
import {
    LightSchema,
    ModelSchema,
    EntitySchema,
    PrimitiveSchema,
    GroupSchema,
    CameraSchema,
    EntityTypeSchema,
} from '../../types/index.ts';
import {
    Color,
    Object3D,
    PerspectiveCamera,
    Raycaster,
    Vector2,
    Vector3,
    type Intersection,
} from 'three/webgpu';

/**
 * `three/webgpu` is deliberately NOT mocked beyond the image loaders. DIVENode and DIVEComponent both
 * rely on real Object3D behaviour -- the `childadded`/`childremoved` and
 * `added`/`removed` events are what keeps the component registry and the tick
 * enrolment in sync -- and a hand-rolled stand-in with `addEventListener:
 * vi.fn()` silently drops all of it.
 */

/**
 * The asset loader is mocked, not the mesh component: model entities now use the
 * real `MeshComponent`, and only the network fetch has to be replaced.
 */
const loadMeshAsset = async (): Promise<Object3D> => {
    const { Object3D, Mesh, BoxGeometry, MeshStandardMaterial } =
        await vi.importActual<typeof import('three/webgpu')>('three/webgpu');
    const gltf = new Object3D();
    gltf.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial()));
    return gltf;
};

/** An asset without content, for the suites that only need the node. */
const loadEmptyAsset = async (): Promise<Object3D> => {
    const { Object3D } =
        await vi.importActual<typeof import('three/webgpu')>('three/webgpu');
    return new Object3D();
};

const loadAsset = vi.fn(loadMeshAsset);

vi.mock('@shopware-ag/dive/assetloader', () => ({
    AssetLoader: vi.fn(function (this: Record<string, unknown>) {
        this.load = loadAsset;
        return this;
    }),
}));

/**
 * The image loaders are replaced: each load hands out a texture named after its
 * url.
 */
const loadAsync = vi.hoisted(() =>
    vi.fn(async (url: string) => {
        const texture = new (await import('three/webgpu')).Texture();
        texture.name = url;
        return texture;
    }),
);

vi.mock('three/examples/jsm/loaders/HDRLoader.js', () => ({
    HDRLoader: vi.fn(function (this: any) {
        this.loadAsync = loadAsync;
    }),
}));

vi.mock('three/examples/jsm/loaders/EXRLoader.js', () => ({
    EXRLoader: vi.fn(function (this: any) {
        this.loadAsync = loadAsync;
    }),
}));

vi.mock('three/webgpu', async (importOriginal) => {
    const actual = await importOriginal<typeof import('three/webgpu')>();

    return {
        ...actual,
        TextureLoader: vi.fn(function (this: any) {
            this.loadAsync = loadAsync;
        }),
    };
});

/**
 * The component mocks below all build on a REAL `Object3D` rather than a
 * hand-rolled object literal. DIVENode keeps its component registry and its tick
 * enrolment in sync through three's own `childadded`/`added` events, and
 * `findEntity` walks the tree with a real `traverse`, so a stand-in without that
 * machinery silently breaks both. The spies are kept so assertions can still
 * observe which setters the gateway called.
 */
/**
 * Puts an object into the gateway's entity registry by hand.
 *
 * For the cases `addEntity` cannot produce -- an unknown entity type is
 * rejected -- but where the gateway still has to cope with finding something
 * under that id.
 */
const registerRaw = (
    gateway: EngineGateway,
    id: string,
    object: Object3D,
): void => {
    object.userData.id = id;
    gateway.root.add(object);
    (gateway as unknown as { _entities: Map<string, Object3D> })._entities.set(
        id,
        object,
    );
};

/** Compares a three vector/euler by component, sidestepping -0 vs 0. */
const expectVec = (
    actual: { x: number; y: number; z: number } | undefined,
    expected: { x: number; y: number; z: number },
): void => {
    expect(actual?.x).toBeCloseTo(expected.x);
    expect(actual?.y).toBeCloseTo(expected.y);
    expect(actual?.z).toBeCloseTo(expected.z);
};

const spyConsoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {});
/**
 * A gateway over a bare root, with the State side stubbed out.
 *
 * The mapping is what these tests are about; whether an action fires on top of
 * it is covered where the wiring lives.
 */
/**
 * Every scene class is replaced by a mock above, so what comes back out is a
 * bag of spies rather than a real DIVEModel. Typed loosely on purpose — the
 * narrowing that `getSceneObject` used to do lives in the schema guards now.
 */
type MockedSceneObject = Record<string, any>;

const findEntity = (
    gateway: EngineGateway,
    entity: { id: string; entityType: EntityTypeSchema },
): MockedSceneObject | undefined =>
    gateway.findEntity(entity) as MockedSceneObject | undefined;

/**
 * Creates an entity and applies its data, which is what `ADD_OBJECT` does.
 *
 * The gateway splits the two so a listener can be attached in between; these
 * tests only care about the result, so they do both at once.
 */
const addEntity = async (
    gateway: EngineGateway,
    entity: EntitySchema,
): Promise<DIVESceneObject | undefined> => {
    const node = gateway.createEntity(entity);
    if (node) await gateway.applyEntity(node, entity);

    return node;
};

/** casts on the product layer through the node's mesh collider, along -Z */
const castAt = (node: DIVENode, origin: Vector3): Intersection[] => {
    node.updateMatrixWorld(true);
    const raycaster = new Raycaster(origin, new Vector3(0, 0, -1));
    raycaster.layers.mask = PRODUCT_LAYER_MASK;
    const intersects: Intersection[] = [];
    node.getComponent(MeshColliderComponent)?.raycast(raycaster, intersects);

    return intersects;
};

/** every bare root a test made, freed after it so the shared image cache empties */
const roots: DIVERoot[] = [];

const makeGateway = (): EngineGateway => {
    const scene = Object.assign(new Object3D(), {
        root: new DIVERoot(),
        grid: { visible: true, setVisibility: vi.fn() },
        background: new Color(0x000000),
        setBackground: vi.fn(),
    });
    const engine = { scene } as unknown as DIVE;
    roots.push(scene.root);
    return new EngineGateway(engine);
};

/** A gateway over a bare root, nothing else in the scene. */
const makeBareGateway = (): EngineGateway => {
    const root = new DIVERoot();
    roots.push(root);
    return new EngineGateway({ scene: { root } } as unknown as DIVE);
};

const cameraSchema = (id: string): CameraSchema => ({
    id,
    entityType: 'camera',
    name: id,
    visible: true,
    position: { x: 0, y: 0, z: 5 },
    target: { x: 0, y: 0, z: 0 },
});

const groupSchema = (id: string): GroupSchema =>
    ({
        id,
        entityType: 'group',
        name: id,
        visible: true,
    }) as GroupSchema;

const modelSchema = (id: string, parentId: string | null): ModelSchema =>
    ({
        id,
        entityType: 'model',
        name: id,
        visible: true,
        uri: 'a.glb',
        position: { x: 1, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        loaded: false,
        parentId,
    }) as ModelSchema;

/** A gateway over a real scene, so what is read back is what the scene recorded. */
/** holds back the next load until the returned function is called */
const holdNextLoad = (): (() => void) => {
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    loadAsync.mockImplementationOnce(async (url: string) => {
        await released;
        const texture = new (await import('three/webgpu')).Texture();
        texture.name = url;
        return texture;
    });
    return release;
};

/** every scene a test made, disposed after it so the shared image cache empties */
const scenes: DIVEScene[] = [];

const makeSceneGateway = (
    settings?: ConstructorParameters<typeof DIVEScene>[0],
): { gateway: EngineGateway; scene: DIVEScene } => {
    const scene = new DIVEScene(settings);
    scenes.push(scene);
    const gateway = new EngineGateway({ scene } as unknown as DIVE);
    return { gateway, scene };
};

describe('plugins/state/EngineGateway', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        loadAsset.mockImplementation(loadMeshAsset);
    });

    afterEach(async () => {
        scenes.splice(0).forEach((scene) => scene.dispose());
        roots.splice(0).forEach((root) => disposeComponents(root));
        await Promise.allSettled(
            loadAsync.mock.results.map((result) => result.value),
        );
        await new Promise((resolve) => setTimeout(resolve));
        textureResourceCache.trim();
        imageResourceCache.trim();
    });

    afterAll(() => {
        spyConsoleWarn.mockRestore();
    });

    describe('findEntity', () => {
        it('should find an entity the gateway created', async () => {
            const gateway = makeGateway();
            await addEntity(gateway, {
                id: 'test-id',
                entityType: 'group',
                name: 'G',
                visible: true,
            } as GroupSchema);

            const found = findEntity(gateway, {
                id: 'test-id',
                entityType: 'group',
            });
            expect(found).toBeDefined();
        });

        it('should not find an object that was added to the tree directly', () => {
            /**
             * findEntity is registry-backed rather than a tree walk, so it only
             * reports things the gateway itself turned into entities
             */
            const gateway = makeGateway();
            const stranger = new Object3D();
            stranger.userData.id = 'smuggled';
            gateway.root.add(stranger);

            expect(
                findEntity(gateway, { id: 'smuggled', entityType: 'model' }),
            ).toBeUndefined();
        });

        it('should return undefined for non-existent id', () => {
            const gateway = makeGateway();
            const found = findEntity(gateway, {
                id: 'non-existent',
                entityType: 'model',
            });
            expect(found).toBeUndefined();
        });

        it('should get scene object by id', async () => {
            const gateway = makeGateway();
            const added = await addEntity(gateway, {
                id: 'test-id',
                entityType: 'group',
                name: 'G',
                visible: true,
            } as GroupSchema);

            const result = findEntity(gateway, {
                id: 'test-id',
                entityType: 'group',
            });
            expect(result).toBe(added);
        });

        it('should return undefined when object is not found', () => {
            const gateway = makeGateway();
            const result = findEntity(gateway, {
                id: 'non-existent-id',
                entityType: 'model',
            });
            expect(result).toBeUndefined();
        });

        it('should update all light properties', async () => {
            const lightData: LightSchema = {
                id: 'light-1',
                entityType: 'light',
                type: 'point',
                name: 'Test Light',
                visible: true,
                position: { x: 1, y: 2, z: 3 },
                intensity: 1.0,
                enabled: true,
                color: '#ffffff',
                parentId: null,
            };

            const gateway = makeGateway();
            await addEntity(gateway, lightData);
            expect(spyConsoleWarn).not.toHaveBeenCalled();

            const light = findEntity(gateway, lightData);
            expect(light).toBeDefined();
            expect(light?.name).toBe('Test Light');
            expect(light?.position.x).toBe(1);
            expect(light?.position.y).toBe(2);
            expect(light?.position.z).toBe(3);
            expect(light?.visible).toBe(true);

            /**
             * a point light node carries one light component, and the schema
             * values land on the three light it owns
             */
            const component = (light as DIVENode).requireComponent(
                PointLightComponent,
            );
            expect(component.light.intensity).toBe(1.0);
            expect(component.light.visible).toBe(true);
            expect((component.light.color as Color).getHexString()).toBe(
                'ffffff',
            );
        });

        it('should compose a scene light from two light components', () => {
            const gateway = makeGateway();
            const node = gateway['_instantiate']({
                id: 'light-scene',
                entityType: 'light',
                type: 'scene',
                name: 'Scene Light',
                visible: true,
                intensity: 1,
                enabled: true,
                color: '#ffffff',
            } as LightSchema) as DIVENode;

            expect(node.getComponents(DIVELightComponent)).toHaveLength(2);
            expect(node.getComponent(HemisphereLightComponent)).toBeDefined();
            expect(node.getComponent(DirectionalLightComponent)).toBeDefined();
        });

        it('should show a point light as a light bulb', async () => {
            const gateway = makeGateway();
            const node = (await addEntity(gateway, {
                id: 'light-point',
                entityType: 'light',
                type: 'point',
                name: 'Point Light',
                visible: true,
                intensity: 1,
                enabled: true,
                color: '#ffffff',
            } as LightSchema)) as DIVENode;

            const sprite = node.requireComponent(SpriteComponent);
            expect(sprite.image).toBe(lightBulbUrl);
            expect(sprite.width).toBeCloseTo(0.2);
            expect(sprite.height).toBeCloseTo(0.2);
            await vi.waitFor(() =>
                expect(sprite.sprite.material.map).not.toBeNull(),
            );
        });

        it('should report a bulb image that fails to load', async () => {
            const error = vi
                .spyOn(console, 'error')
                .mockImplementation(() => {});
            const setImage = vi
                .spyOn(SpriteComponent.prototype, 'setImage')
                .mockRejectedValueOnce(new Error('offline'));

            const gateway = makeGateway();
            await addEntity(gateway, {
                id: 'light-point',
                entityType: 'light',
                type: 'point',
                name: 'Point Light',
                visible: true,
                intensity: 1,
                enabled: true,
                color: '#ffffff',
            } as LightSchema);

            await vi.waitFor(() =>
                expect(error).toHaveBeenCalledWith(
                    'EngineGateway: light bulb failed',
                    expect.any(Error),
                ),
            );
            error.mockRestore();
            setImage.mockRestore();
        });

        it('should give a point light a sphere collider the size of its bulb', async () => {
            const gateway = makeGateway();
            const node = (await addEntity(gateway, {
                id: 'light-point',
                entityType: 'light',
                type: 'point',
                name: 'Point Light',
                visible: true,
                intensity: 1,
                enabled: true,
                color: '#ffffff',
            } as LightSchema)) as DIVENode;

            const collider = node.requireComponent(SphereColliderComponent);
            expect(collider.radius).toBeCloseTo(0.1);
            expect(collider.getCenter(new Vector3()).toArray()).toEqual([
                0, 0, 0,
            ]);
        });

        it('should tint the bulb in the light colour and fade it with the intensity', async () => {
            const gateway = makeGateway();
            const node = (await addEntity(gateway, {
                id: 'light-point',
                entityType: 'light',
                type: 'point',
                name: 'Point Light',
                visible: true,
                intensity: 0.5,
                enabled: true,
                color: '#ff0000',
            } as LightSchema)) as DIVENode;
            const sprite = node.requireComponent(SpriteComponent);

            expect(sprite.color.getHexString()).toBe('ff0000');
            expect(sprite.opacity).toBeCloseTo(0.4);

            await gateway.updateEntity({
                id: 'light-point',
                entityType: 'light',
                color: '#0000ff',
                intensity: 10,
            });

            // a bright light never makes the bulb more than 0.8 opaque
            expect(sprite.color.getHexString()).toBe('0000ff');
            expect(sprite.opacity).toBe(0.8);
        });

        it('should make the point light hittable on the proxy layer only', () => {
            const gateway = makeGateway();
            const node = gateway['_instantiate']({
                id: 'light-point',
                entityType: 'light',
                type: 'point',
                name: 'Point Light',
                visible: true,
                intensity: 1,
                enabled: true,
                color: '#ffffff',
            } as LightSchema) as DIVENode;
            node.position.set(1, 2, 3);
            node.updateMatrixWorld(true);
            const collider = node.requireComponent(SphereColliderComponent);

            // grazing the bulb's rim from above
            const raycaster = new Raycaster(
                new Vector3(1.09, 10, 3),
                new Vector3(0, -1, 0),
            );
            const intersects: Intersection[] = [];

            raycaster.layers.mask = PRODUCT_LAYER_MASK;
            collider.raycast(raycaster, intersects);
            expect(intersects).toHaveLength(0);

            raycaster.layers.mask = PROXY_LAYER_MASK;
            collider.raycast(raycaster, intersects);
            expect(intersects).toHaveLength(1);
            expect(intersects[0].object).toBe(node);
        });

        it('should give no other light a collider', () => {
            const gateway = makeGateway();
            const node = gateway['_instantiate']({
                id: 'light-ambient',
                entityType: 'light',
                type: 'ambient',
                name: 'Ambient',
                visible: true,
                intensity: 1,
                enabled: true,
                color: '#ffffff',
            } as LightSchema) as DIVENode;

            expect(node.getComponent(SphereColliderComponent)).toBeUndefined();
        });

        it('should give an ambient light one ambient component', async () => {
            // the one light type no test had reached through the gateway
            const lightData: LightSchema = {
                id: 'light-ambient',
                entityType: 'light',
                type: 'ambient',
                name: 'Ambient',
                visible: true,
                position: { x: 0, y: 0, z: 0 },
                intensity: 0.5,
                enabled: true,
                color: '#ff0000',
                parentId: null,
            };

            const gateway = makeGateway();
            await addEntity(gateway, lightData);
            expect(spyConsoleWarn).not.toHaveBeenCalled();

            const node = findEntity(gateway, lightData) as DIVENode;
            expect(node.getComponents(DIVELightComponent)).toHaveLength(1);

            const component = node.requireComponent(AmbientLightComponent);
            expect(component.light.intensity).toBe(0.5);
            expect((component.light.color as Color).getHexString()).toBe(
                'ff0000',
            );
        });

        it('should apply intensity to every light component with its own factor', () => {
            const gateway = makeGateway();
            const node = gateway['_instantiate']({
                id: 'light-scene',
                entityType: 'light',
                type: 'scene',
            } as LightSchema) as DIVENode;

            gateway['_applyLight'](node, {
                id: 'light-scene',
                entityType: 'light',
                intensity: 2,
            } as never);

            // the factors that used to be hard-coded in DIVESceneLight
            expect(
                node.requireComponent(HemisphereLightComponent).light.intensity,
            ).toBe(4);
            expect(
                node.requireComponent(DirectionalLightComponent).light
                    .intensity,
            ).toBe(6);
        });

        it('should throw when the light type is unknown', () => {
            const gateway = makeGateway();

            expect(() =>
                gateway['_instantiate']({
                    id: 'light-bogus',
                    entityType: 'light',
                    type: 'sunbeam',
                } as unknown as LightSchema),
            ).toThrow(/Unknown light type/);
        });

        it('should update all model properties', async () => {
            const modelData: ModelSchema = {
                id: 'model-1',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
                material: { color: '#ffffff' },
                parentId: null,
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData);
            const model = findEntity(gateway, modelData);
            expect(model).toBeDefined();
            expect(model?.name).toBe('Test Model');
            expectVec(model?.position, modelData.position);
            expectVec(model?.rotation, modelData.rotation);
            expectVec(model?.scale, modelData.scale);
            expect(model?.visible).toBe(modelData.visible);
            expect(
                model
                    ?.requireComponent(MeshComponent)
                    .material?.color.getHexString(),
            ).toBe('ffffff');
        });

        it('should write the transform after the asset, not before', async () => {
            /**
             * setFromGLTF copies the glTF root's transform onto the node, so a
             * transform written before the asset arrives is thrown away
             */
            const { Object3D } =
                await vi.importActual<typeof import('three/webgpu')>(
                    'three/webgpu',
                );
            const gltf = new Object3D();
            gltf.position.set(9, 9, 9);
            loadAsset.mockResolvedValueOnce(gltf);

            const modelData: ModelSchema = {
                id: 'model-late',
                entityType: 'model',
                name: 'M',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
                parentId: null,
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData);

            // the schema wins, not the asset
            expectVec(findEntity(gateway, modelData)?.position, {
                x: 1,
                y: 2,
                z: 3,
            });
        });

        it('should update all primitive properties', async () => {
            const primitiveData: PrimitiveSchema = {
                id: 'primitive-1',
                entityType: 'primitive',
                name: 'Test Primitive',
                visible: true,
                geometry: { name: 'box', width: 1, height: 1, depth: 1 },
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                material: { color: '#ffffff' },
                parentId: null,
            };

            const gateway = makeGateway();
            await addEntity(gateway, primitiveData);
            const primitive = findEntity(gateway, primitiveData);
            expect(primitive).toBeDefined();
            expect(primitive?.name).toBe('Test Primitive');
            expect(
                primitive?.requireComponent(PrimitiveComponent).mesh?.geometry
                    .attributes.position,
            ).toBeDefined();
            expectVec(primitive?.position, primitiveData.position);
            expectVec(primitive?.rotation, primitiveData.rotation);
            expectVec(primitive?.scale, primitiveData.scale);
            expect(primitive?.visible).toBe(primitiveData.visible);
            expect(
                primitive
                    ?.requireComponent(MeshComponent)
                    .material?.color.getHexString(),
            ).toBe('ffffff');
        });

        it('should update all group properties', async () => {
            const groupData: GroupSchema = {
                id: 'group-1',
                entityType: 'group',
                name: 'Test Group',
                visible: true,
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                linksVisible: true,
                parentId: null,
            };

            const gateway = makeGateway();
            await addEntity(gateway, groupData);
            const group = findEntity(gateway, groupData);
            expect(group).toBeDefined();
            expect(group?.name).toBe('Test Group');
            expectVec(group?.position, groupData.position);
            expectVec(group?.rotation, groupData.rotation);
            expectVec(group?.scale, groupData.scale);
            expect(group?.visible).toBe(groupData.visible);
            // all member lines share one LineSegments, so one flag covers them
            expect(
                group?.requireComponent(MultiLineComponent).lines.visible,
            ).toBe(groupData.linksVisible);
        });

        it('should add a model object', async () => {
            const modelData: ModelSchema = {
                id: 'model-1',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData);
            const model = findEntity(gateway, modelData);
            expect(model).toBeDefined();
            expect(model?.userData.uri).toBe('test.glb');
            expect(model?.userData.id).toBe('model-1');
        });

        it('should add a primitive object', async () => {
            const primitiveData: PrimitiveSchema = {
                id: 'primitive-1',
                entityType: 'primitive',
                name: 'Test Primitive',
                visible: true,
                geometry: { name: 'box', width: 1, height: 1, depth: 1 },
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            };

            const gateway = makeGateway();
            await addEntity(gateway, primitiveData);
            const primitive = findEntity(gateway, primitiveData);
            expect(primitive).toBeDefined();
            expect(primitive?.userData.id).toBe('primitive-1');
        });

        it('should add a group object', async () => {
            const groupData: GroupSchema = {
                id: 'group-1',
                entityType: 'group',
                name: 'Test Group',
                visible: true,
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            };

            const gateway = makeGateway();
            await addEntity(gateway, groupData);
            const group = findEntity(gateway, groupData);
            expect(group).toBeDefined();
            expect(group?.userData.id).toBe('group-1');
        });

        it('should handle CAMERA objects', async () => {
            const cameraData: CameraSchema = {
                id: 'camera-1',
                entityType: 'camera',
                name: 'Test Camera',
                visible: true,
                position: { x: 1, y: 2, z: 3 },
                target: { x: 0, y: 0, z: 0 },
            };

            const gateway = makeGateway();
            await addEntity(gateway, cameraData);

            const camera = findEntity(gateway, cameraData) as DIVENode;
            expect(camera).toBeInstanceOf(DIVENode);
            expect(camera.parent).toBe(gateway.root);
            // a box of 12 edges and a pyramid of 8
            expect(camera.getComponent(MultiLineComponent)?.lineCount).toBe(20);
            expect(camera.getComponent(BoxColliderComponent)?.isEmpty()).toBe(
                false,
            );
            expectVec(camera.position, cameraData.position);
            expectVec(readCameraTarget(camera), cameraData.target);
        });

        it('should span the collider over the camera icon', async () => {
            const gateway = makeGateway();
            await addEntity(gateway, cameraSchema('c'));

            const collider = (
                findEntity(gateway, {
                    id: 'c',
                    entityType: 'camera',
                }) as DIVENode
            ).requireComponent(BoxColliderComponent);
            const center = collider.getCenter(new Vector3());
            const size = collider.getSize(new Vector3());

            // lens base on the node's plane, body behind it down to -0.4
            expectVec(size, { x: 0.24, y: 0.18, z: 0.4 });
            expectVec(center, { x: 0, y: 0, z: -0.2 });
        });

        it('should make the camera hittable on the proxy layer only', async () => {
            const gateway = makeGateway();
            await addEntity(gateway, cameraSchema('c'));
            const camera = findEntity(gateway, {
                id: 'c',
                entityType: 'camera',
            }) as DIVENode;
            camera.updateMatrixWorld(true);
            const collider = camera.requireComponent(BoxColliderComponent);

            // straight down onto the icon from above
            const raycaster = new Raycaster(
                camera.localToWorld(new Vector3(0, 5, -0.2)),
                new Vector3(0, -1, 0),
            );
            const intersects: Intersection[] = [];

            raycaster.layers.mask = PRODUCT_LAYER_MASK;
            collider.raycast(raycaster, intersects);
            expect(intersects).toHaveLength(0);

            raycaster.layers.mask = PROXY_LAYER_MASK;
            collider.raycast(raycaster, intersects);
            expect(intersects).toHaveLength(1);
            expect(intersects[0].object).toBe(camera);
            expect(camera.children).toHaveLength(
                camera.requireComponent(MultiLineComponent).contributions
                    .length,
            );
        });

        it('should keep the camera icon behind the eye', async () => {
            /** a view camera on the node looks along +Z, past its near plane */
            const gateway = makeGateway();
            await addEntity(gateway, cameraSchema('c'));

            const icon = (
                findEntity(gateway, {
                    id: 'c',
                    entityType: 'camera',
                }) as DIVENode
            ).requireComponent(MultiLineComponent);
            icon.computeBoundingBox();

            expect(icon.boundingBox!.max.z).toBeLessThanOrEqual(0);
        });

        it('should warn for unknown entity type', async () => {
            const unknownData = {
                id: 'unknown',
                entityType: 'unknown' as EntityTypeSchema,
                name: 'Unknown',
                visible: true,
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            } as unknown as EntitySchema;

            const gateway = makeGateway();
            await expect(addEntity(gateway, unknownData)).rejects.toThrow(
                'EngineGateway.addEntity: Unknown entity type: unknown',
            );
        });

        it('should warn and return the existing object when adding a duplicate id', async () => {
            const modelData: ModelSchema = {
                id: 'model-duplicate',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
            };

            const gateway = makeGateway();
            const firstObject = await addEntity(gateway, modelData);
            const duplicateObject = await addEntity(gateway, modelData);

            expect(duplicateObject).toBe(firstObject);
            expect(spyConsoleWarn).toHaveBeenCalledWith(
                'EngineGateway.createEntity: Scene object with id model-duplicate already exists',
            );
        });
    });

    describe('updateEntity', () => {
        it('should update existing object properties', async () => {
            const modelData: ModelSchema = {
                id: 'model-1',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData);
            const model = findEntity(gateway, modelData);
            expect(model).toBeDefined();

            const updatedData = {
                ...modelData,
                position: { x: 2, y: 3, z: 4 },
            };

            await gateway.updateEntity(updatedData);
            expectVec(model?.position, updatedData.position);
        });

        it('should update existing light properties', async () => {
            const lightData: LightSchema = {
                id: 'light-1',
                entityType: 'light',
                type: 'point',
                name: 'Test Light',
                visible: true,
                position: { x: 1, y: 2, z: 3 },
                intensity: 1.0,
                enabled: true,
                color: '#ffffff',
            };

            const gateway = makeGateway();
            await addEntity(gateway, lightData);
            const light = findEntity(gateway, lightData);
            expect(light).toBeDefined();

            const updatedData = {
                ...lightData,
                intensity: 2.0,
                color: '#ff0000',
            };

            await gateway.updateEntity(updatedData);

            const component = (light as DIVENode).requireComponent(
                PointLightComponent,
            );
            expect(component.light.intensity).toBe(2.0);
            expect((component.light.color as Color).getHexString()).toBe(
                'ff0000',
            );
        });

        it('should update existing primitive properties', async () => {
            const primitiveData: PrimitiveSchema = {
                id: 'primitive-1',
                entityType: 'primitive',
                name: 'Test Primitive',
                visible: true,
                geometry: { name: 'box', width: 1, height: 1, depth: 1 },
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            };

            const gateway = makeGateway();
            await addEntity(gateway, primitiveData);
            const primitive = findEntity(gateway, primitiveData);
            expect(primitive).toBeDefined();

            const updatedData = {
                ...primitiveData,
                geometry: {
                    name: 'box' as DIVEGeometryType,
                    width: 2,
                    height: 2,
                    depth: 2,
                },
            };

            await gateway.updateEntity(updatedData);
            expect(
                (primitive as DIVENode).requireComponent(PrimitiveComponent)
                    .mesh?.geometry.attributes.position,
            ).toBeDefined();
        });

        it('should update existing group properties', async () => {
            const groupData: GroupSchema = {
                id: 'group-1',
                entityType: 'group',
                name: 'Test Group',
                visible: true,
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            };

            const gateway = makeGateway();
            await addEntity(gateway, groupData);
            const group = findEntity(gateway, groupData);
            expect(group).toBeDefined();

            const updatedData = {
                ...groupData,
                visible: false,
                linksVisible: true,
            };

            await gateway.updateEntity(updatedData);
            expect((group as DIVENode).visible).toBe(false);
        });

        it('should handle update of non-existent object', async () => {
            const nonExistentData = {
                id: 'non-existent',
                entityType: 'model' as EntityTypeSchema,
                name: 'Non Existent',
                visible: true,
            };

            const gateway = makeGateway();
            await gateway.updateEntity(nonExistentData);
            expect(spyConsoleWarn).toHaveBeenCalledWith(
                'EngineGateway.updateEntity: Scene object with id non-existent does not exist',
            );
        });

        it('should handle CAMERA update', async () => {
            const cameraData = {
                id: 'camera-1',
                entityType: 'camera' as EntityTypeSchema,
                name: 'Test CAMERA',
                visible: true,
            };

            const gateway = makeGateway();
            await gateway.updateEntity(cameraData);
            expect(spyConsoleWarn).toHaveBeenCalledWith(
                'EngineGateway.updateEntity: Scene object with id camera-1 does not exist',
            );
        });

        it('should keep a CAMERA looking at its target when only the position changes', async () => {
            const gateway = makeGateway();
            await addEntity(gateway, cameraSchema('camera-1'));

            await gateway.updateEntity({
                id: 'camera-1',
                entityType: 'camera',
                position: { x: 0, y: 5, z: 5 },
            });

            const camera = findEntity(gateway, cameraSchema('camera-1'));
            expectVec(camera?.position, { x: 0, y: 5, z: 5 });
            expectVec(readCameraTarget(camera as DIVENode), {
                x: 0,
                y: 0,
                z: 0,
            });
        });

        it('should aim a CAMERA at a new target', async () => {
            const gateway = makeGateway();
            await addEntity(gateway, cameraSchema('camera-1'));

            await gateway.updateEntity({
                id: 'camera-1',
                entityType: 'camera',
                target: { x: 1, y: 1, z: 0 },
            });

            const camera = findEntity(gateway, cameraSchema('camera-1'));
            expectVec(camera?.position, { x: 0, y: 0, z: 5 });
            expectVec(readCameraTarget(camera as DIVENode), {
                x: 1,
                y: 1,
                z: 0,
            });
        });

        it('should carry a CAMERA and its target along with its group', async () => {
            const gateway = makeGateway();
            await addEntity(gateway, groupSchema('group-1'));
            await addEntity(gateway, {
                ...cameraSchema('camera-1'),
                parentId: 'group-1',
            });

            await gateway.updateEntity({
                id: 'group-1',
                entityType: 'group',
                position: { x: 10, y: 0, z: 0 },
                rotation: { x: 0, y: Math.PI / 2, z: 0 },
            });

            const camera = findEntity(
                gateway,
                cameraSchema('camera-1'),
            ) as DIVENode;
            expectVec(camera.getWorldPosition(new Vector3()), {
                x: 15,
                y: 0,
                z: 0,
            });
            expectVec(readCameraTarget(camera), { x: 10, y: 0, z: 0 });
        });

        it('should warn for unknown entity type in update', async () => {
            const unknownData = {
                id: 'unknown',
                entityType: 'unknown' as EntityTypeSchema,
                name: 'Unknown',
            };

            const gateway = makeGateway();
            await gateway.updateEntity(unknownData);
            expect(spyConsoleWarn).toHaveBeenCalled();
            expect(spyConsoleWarn).toHaveBeenCalledWith(
                'EngineGateway.updateEntity: Scene object with id unknown does not exist',
            );
        });

        it('should throw for unknown entity type when the object exists', async () => {
            const unknownData = {
                id: 'unknown',
                entityType: 'unknown' as EntityTypeSchema,
                name: 'Unknown',
            };

            const gateway = makeGateway();
            registerRaw(gateway, unknownData.id, new Object3D());

            await expect(gateway.updateEntity(unknownData)).rejects.toThrow(
                'EngineGateway.updateEntity: Unknown entity type: unknown',
            );
        });
    });

    describe('removeEntity', () => {
        it('should remove object from scene', async () => {
            const modelData: ModelSchema = {
                id: 'model-1',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData);
            const model = findEntity(gateway, modelData);
            expect(model).toBeDefined();

            if (model) {
                model.parent = gateway.root;
                gateway.root.children = [model as unknown as Object3D];
            }

            gateway.removeEntity(modelData);
            const deletedModel = findEntity(gateway, modelData);
            expect(deletedModel).toBeUndefined();
        });

        it('should warn when trying to delete non-existent object', () => {
            const nonExistentData = {
                id: 'non-existent',
                entityType: 'model' as EntityTypeSchema,
                name: 'Non Existent',
                visible: true,
            };

            const gateway = makeGateway();
            gateway.removeEntity(nonExistentData);
            expect(spyConsoleWarn).toHaveBeenCalledWith(
                'EngineGateway.removeEntity: Object with id non-existent not found',
            );
        });

        it('should handle CAMERA deletion', () => {
            const cameraData: CameraSchema = {
                id: 'camera-1',
                entityType: 'camera',
                name: 'Test CAMERA',
                visible: true,
                position: { x: 1, y: 2, z: 3 },
                target: { x: 0, y: 0, z: 0 },
            };

            const gateway = makeGateway();
            gateway.removeEntity(cameraData);
            expect(spyConsoleWarn).toHaveBeenCalledWith(
                'EngineGateway.removeEntity: Object with id camera-1 not found',
            );
        });

        it('should remove whatever it finds, whatever the entity type says', () => {
            // Removal does not need to know what kind of thing it is holding:
            // it detaches the gizmo and takes the object out. addEntity is the
            // only side that has to map an entity type onto a class, so the
            // second switch that used to sit here was noise — and it made a
            // camera object, once in the scene, impossible to get rid of.
            const cameraData: CameraSchema = {
                id: 'camera-1',
                entityType: 'camera',
                name: 'Test CAMERA',
                visible: true,
                position: { x: 1, y: 2, z: 3 },
                target: { x: 0, y: 0, z: 0 },
            };

            const gateway = makeGateway();
            const cameraObject = new Object3D();
            registerRaw(gateway, cameraData.id, cameraObject);

            gateway.removeEntity(cameraData);

            expect(spyConsoleWarn).not.toHaveBeenCalled();
            expect(findEntity(gateway, cameraData)).toBeUndefined();
        });

        it('should remove an object whose entity type it does not recognise', () => {
            const unknownData = {
                id: 'unknown',
                entityType: 'unknown' as EntityTypeSchema,
                name: 'Unknown',
            };

            const gateway = makeGateway();
            const stranger = new Object3D();
            stranger.userData.id = 'unknown';
            gateway.root.add(stranger);

            gateway.removeEntity(unknownData);

            expect(findEntity(gateway, unknownData)).toBeUndefined();
        });

        it('should handle group member detachment', async () => {
            const groupData: GroupSchema = {
                id: 'group-1',
                entityType: 'group',
                name: 'Test Group',
                visible: true,
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            };

            const memberData: ModelSchema = {
                id: 'member-1',
                entityType: 'model',
                name: 'Test Member',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
                parentId: 'group-1',
            };

            const gateway = makeGateway();
            await addEntity(gateway, groupData);
            await addEntity(gateway, memberData);

            const group = findEntity(gateway, groupData);
            const member = findEntity(gateway, memberData);

            expect(group).toBeDefined();
            expect(member).toBeDefined();

            if (group && member) {
                (group as any).members = [member];
                group.parent = gateway.root;
            }

            gateway.removeEntity(groupData);
            // members are re-parented to the root rather than deleted with the group
            expect(member!.parent).toBe(gateway.root);
        });

        it('should free the GPU resources its components held', async () => {
            /**
             * unparenting alone leaks: the detached node is out of the graph, so
             * the final Scene.dispose can no longer find it to dispose it
             */
            const modelData: ModelSchema = {
                id: 'model-1',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData);
            const model = findEntity(gateway, modelData) as unknown as DIVENode;
            const disposals = model.components.map((component) =>
                vi.spyOn(component, 'dispose'),
            );
            expect(disposals.length).toBeGreaterThan(0);

            gateway.removeEntity(modelData);

            disposals.forEach((dispose) => expect(dispose).toHaveBeenCalled());
        });

        it('should free the resources of nodes it takes down with it', async () => {
            /**
             * direct child nodes are re-parented to the root and survive, so what
             * goes down with the entity is whatever hangs below a plain Object3D
             * -- and its components have to be disposed too
             */
            const modelData: ModelSchema = {
                id: 'model-1',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData);
            const model = findEntity(gateway, modelData) as unknown as DIVENode;

            const wrapper = new Object3D();
            const nested = new DIVENode();
            const nestedComponent = nested.addComponent(
                new BoundingBoxComponent(),
            );
            wrapper.add(nested);
            model.add(wrapper);
            const disposed = vi.spyOn(nestedComponent, 'dispose');

            gateway.removeEntity(modelData);

            expect(disposed).toHaveBeenCalled();
        });

        it('should keep the resources of the child nodes it hands to the root', async () => {
            // they survive the deletion, so disposing them would break them
            const groupData = {
                id: 'group-1',
                entityType: 'group' as const,
                name: 'Test Group',
                visible: true,
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            } as unknown as EntitySchema;

            const gateway = makeGateway();
            await addEntity(gateway, groupData);
            const group = findEntity(gateway, groupData) as unknown as DIVENode;

            const member = new DIVENode();
            const memberComponent = member.addComponent(
                new BoundingBoxComponent(),
            );
            group.add(member);
            const disposed = vi.spyOn(memberComponent, 'dispose');

            gateway.removeEntity(groupData);

            expect(member.parent).toBe(gateway.root);
            expect(disposed).not.toHaveBeenCalled();
        });

        it('should cope with a node that was already unparented', async () => {
            // `parent!.remove(...)` threw on a node someone detached elsewhere
            const modelData: ModelSchema = {
                id: 'model-1',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData);
            const model = findEntity(gateway, modelData)!;
            model.removeFromParent();

            expect(() => gateway.removeEntity(modelData)).not.toThrow();
        });

        it('should handle transform controls detachment', async () => {
            const modelData: ModelSchema = {
                id: 'model-1',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
            };

            const mockTransformControls = Object.assign(new Object3D(), {
                isTransformControls: true,
                detach: vi.fn(),
            });

            const mockScene = Object.assign(new Object3D(), {
                isDIVEScene: true,
            });
            mockScene.children = [mockTransformControls];

            const gateway = makeGateway();
            await addEntity(gateway, modelData);
            const model = findEntity(gateway, modelData);
            expect(model).toBeDefined();

            if (model) {
                model.parent = gateway.root;
                gateway.root.parent = mockScene;
            }

            gateway.removeEntity(modelData);
            expect(mockTransformControls.detach).toHaveBeenCalled();
        });

        it('should handle primitive deletion', async () => {
            const primitiveData: PrimitiveSchema = {
                id: 'primitive-1',
                entityType: 'primitive',
                name: 'Test Primitive',
                visible: true,
                geometry: { name: 'box', width: 1, height: 1, depth: 1 },
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            };

            const mockTransformControls = Object.assign(new Object3D(), {
                isTransformControls: true,
                detach: vi.fn(),
            });

            const mockScene = Object.assign(new Object3D(), {
                isDIVEScene: true,
            });
            mockScene.children = [mockTransformControls];

            const gateway = makeGateway();
            await addEntity(gateway, primitiveData);
            const primitive = findEntity(gateway, primitiveData);
            expect(primitive).toBeDefined();

            if (primitive) {
                primitive.parent = gateway.root;
                gateway.root.parent = mockScene;
            }

            gateway.removeEntity(primitiveData);
            expect(mockTransformControls.detach).toHaveBeenCalled();
        });

        it('should handle group deletion with transform controls', async () => {
            const groupData: GroupSchema = {
                id: 'group-1',
                entityType: 'group',
                name: 'Test Group',
                visible: true,
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            };

            const mockTransformControls = Object.assign(new Object3D(), {
                isTransformControls: true,
                detach: vi.fn(),
            });

            const mockScene = Object.assign(new Object3D(), {
                isDIVEScene: true,
            });
            mockScene.children = [mockTransformControls];

            const gateway = makeGateway();
            await addEntity(gateway, groupData);
            const group = findEntity(gateway, groupData);
            expect(group).toBeDefined();

            const member = new DIVENode();
            if (group) {
                gateway.root.parent = mockScene;
                group.add(member);
            }

            gateway.removeEntity(groupData);
            expect(mockTransformControls.detach).toHaveBeenCalled();
            // the member outlives the group at the root
            expect(member.parent).toBe(gateway.root);
        });
    });

    describe('_setParent', () => {
        it('should warn when the entity itself is not in the scene', () => {
            // reachable through a patch that carries a parentId for an id that
            // was never added
            const gateway = makeGateway();

            gateway['_setParent']({
                id: 'ghost',
                entityType: 'model',
                parentId: null,
            });

            expect(spyConsoleWarn).toHaveBeenCalledWith(
                'EngineGateway._setParent: ghost is not in the scene',
            );
        });

        it('should set parent-child relationship', async () => {
            const parentData: GroupSchema = {
                id: 'parent-1',
                entityType: 'group',
                name: 'Parent Group',
                visible: true,
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            };

            const childData: ModelSchema = {
                id: 'child-1',
                entityType: 'model',
                name: 'Child Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
                parentId: 'parent-1',
            };

            const gateway = makeGateway();
            await addEntity(gateway, parentData);
            await addEntity(gateway, childData);

            const parent = findEntity(gateway, parentData);
            const child = findEntity(gateway, childData);

            expect(parent).toBeDefined();
            expect(child).toBeDefined();
            expect(child?.parent).toBe(parent);
        });

        it('should attach to gateway when parent is null', async () => {
            const childData: ModelSchema = {
                id: 'child-1',
                entityType: 'model',
                name: 'Child Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
                parentId: null,
            };

            const gateway = makeGateway();
            await addEntity(gateway, childData);
            const child = findEntity(gateway, childData);
            expect(child).toBeDefined();
            expect(child?.parent).toBe(gateway.root);
        });

        it('should handle non-existent parent', async () => {
            const childData: ModelSchema = {
                id: 'child-1',
                entityType: 'model',
                name: 'Child Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
                parentId: 'non-existent',
            };

            const gateway = makeGateway();
            await addEntity(gateway, childData);
            const child = findEntity(gateway, childData);
            expect(child).toBeDefined();
            // When parent doesn't exist, the object should remain where it is
            expect(child?.parent).toBe(gateway.root);
        });

        it('should handle non-existent object', async () => {
            const modelData: ModelSchema = {
                id: 'model-1',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
                parentId: 'parent-1',
            };

            const gateway = makeGateway();
            // Don't add the object to the scene
            await gateway.updateEntity(modelData);
            // nothing to re-parent, so the root gained no model
            expect(
                gateway.root.children.some(
                    (child) => child.userData.id === modelData.id,
                ),
            ).toBe(false);
        });
    });

    describe('_applyLight', () => {
        it('should handle light with undefined properties', async () => {
            const lightData: Partial<LightSchema> & {
                id: string;
                entityType: string;
                type: string;
            } = {
                id: 'light-1',
                entityType: 'light',
                type: 'point',
                name: undefined,
                visible: undefined,
                position: undefined,
                intensity: undefined,
                enabled: undefined,
                color: undefined,
            };

            const gateway = makeGateway();
            await addEntity(gateway, lightData as LightSchema);
            const light = findEntity(gateway, lightData);
            expect(light).toBeDefined();
        });

        it('should only touch the fields a patch carries', async () => {
            const gateway = makeGateway();
            await addEntity(gateway, {
                id: 'light-1',
                entityType: 'light',
                type: 'point',
                name: 'Lamp',
                intensity: 2,
            } as LightSchema);

            const light = findEntity(gateway, {
                id: 'light-1',
                entityType: 'light',
            }) as DIVENode;
            const component = light.requireComponent(PointLightComponent);

            const setIntensity = vi.spyOn(component, 'setIntensity');
            const setColor = vi.spyOn(component, 'setColor');
            const setEnabled = vi.spyOn(component, 'setEnabled');

            await gateway.updateEntity({
                id: 'light-1',
                entityType: 'light',
                name: 'Renamed',
            });

            expect(light.name).toBe('Renamed');
            // absent means unchanged, so no other setter runs
            expect(setIntensity).not.toHaveBeenCalled();
            expect(setColor).not.toHaveBeenCalled();
            expect(setEnabled).not.toHaveBeenCalled();
        });
    });

    describe('model asset loading', () => {
        const addModel = async (
            gateway: EngineGateway,
            uri: string,
        ): Promise<any> => {
            await addEntity(gateway, {
                id: 'model-1',
                entityType: 'model',
                name: 'M',
                uri,
            } as ModelSchema);

            return findEntity(gateway, {
                id: 'model-1',
                entityType: 'model',
            }) as any;
        };

        it('should load the asset when the model is added', async () => {
            const gateway = makeGateway();
            const model = await addModel(gateway, 'a.glb');

            expect(loadAsset).toHaveBeenCalledWith('a.glb');
            expect(model.userData.uri).toBe('a.glb');
        });

        it('should not fetch the asset again when the uri is unchanged', async () => {
            const gateway = makeGateway();
            const model = await addModel(gateway, 'a.glb');
            loadAsset.mockClear();

            await gateway.updateEntity({
                id: 'model-1',
                entityType: 'model',
                uri: 'a.glb',
                position: { x: 1, y: 2, z: 3 },
            });

            expect(loadAsset).not.toHaveBeenCalled();
            // the rest of the patch still applies
            expectVec(model.position, { x: 1, y: 2, z: 3 });
        });

        it('should fetch the asset when the uri changed', async () => {
            const gateway = makeGateway();
            const model = await addModel(gateway, 'a.glb');
            loadAsset.mockClear();

            await gateway.updateEntity({
                id: 'model-1',
                entityType: 'model',
                uri: 'b.glb',
            });

            expect(loadAsset).toHaveBeenCalledWith('b.glb');
            expect(model.userData.uri).toBe('b.glb');
        });

        it('should make the loaded asset hittable through a mesh collider', async () => {
            const gateway = makeGateway();
            const model = (await addModel(gateway, 'a.glb')) as DIVENode;

            const hits = castAt(model, new Vector3(0, 0, 10));

            expect(hits).toHaveLength(1);
            expect(hits[0].object).toBe(model);
            expect(hits[0].distance).toBeCloseTo(9.5);
        });
    });

    describe('removing a light', () => {
        it('should handle light with transform controls', async () => {
            const lightData: LightSchema = {
                id: 'light-1',
                entityType: 'light',
                type: 'point',
                name: 'Test Light',
                visible: true,
                position: { x: 1, y: 2, z: 3 },
                intensity: 1.0,
                enabled: true,
                color: '#ffffff',
            };

            const mockTransformControls = Object.assign(new Object3D(), {
                isTransformControls: true,
                detach: vi.fn(),
            });

            const mockScene = Object.assign(new Object3D(), {
                isDIVEScene: true,
            });
            mockScene.children = [mockTransformControls];

            const gateway = makeGateway();
            await addEntity(gateway, lightData);
            const light = findEntity(gateway, lightData);
            expect(light).toBeDefined();

            if (light) {
                light.parent = gateway.root;
                gateway.root.parent = mockScene;
            }

            gateway.removeEntity(lightData);
            expect(mockTransformControls.detach).toHaveBeenCalled();
        });

        it('should handle non-existent light', () => {
            const lightData: LightSchema = {
                id: 'non-existent-light',
                entityType: 'light',
                type: 'point',
                name: 'Test Light',
                visible: true,
                position: { x: 1, y: 2, z: 3 },
                intensity: 1.0,
                enabled: true,
                color: '#ffffff',
            };

            const gateway = makeGateway();
            gateway.removeEntity(lightData);
            expect(spyConsoleWarn).toHaveBeenCalledWith(
                'EngineGateway.removeEntity: Object with id non-existent-light not found',
            );
        });
    });

    describe('removing a group', () => {
        it('should handle group with transform controls and members', async () => {
            const groupData: GroupSchema = {
                id: 'group-1',
                entityType: 'group',
                name: 'Test Group',
                visible: true,
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            };

            const mockTransformControls = Object.assign(new Object3D(), {
                isTransformControls: true,
                detach: vi.fn(),
            });

            const mockScene = Object.assign(new Object3D(), {
                isDIVEScene: true,
            });
            mockScene.children = [mockTransformControls];

            const gateway = makeGateway();
            await addEntity(gateway, groupData);
            const group = findEntity(gateway, groupData);
            expect(group).toBeDefined();

            const member = new DIVENode();
            if (group) {
                gateway.root.parent = mockScene;
                group.add(member);
            }

            gateway.removeEntity(groupData);
            expect(mockTransformControls.detach).toHaveBeenCalled();
            // the member outlives the group at the root
            expect(member.parent).toBe(gateway.root);
        });

        it('should handle non-existent group', () => {
            const groupData: GroupSchema = {
                id: 'non-existent-group',
                entityType: 'group',
                name: 'Test Group',
                visible: true,
                position: { x: 0, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            };

            const gateway = makeGateway();
            gateway.removeEntity(groupData);
            expect(spyConsoleWarn).toHaveBeenCalledWith(
                'EngineGateway.removeEntity: Object with id non-existent-group not found',
            );
        });
    });

    describe('_setParent', () => {
        it('should handle object with null parentId', async () => {
            const modelData: ModelSchema = {
                id: 'model-1',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
                parentId: null,
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData);
            const model = findEntity(gateway, modelData);
            expect(model).toBeDefined();
            expect(model?.parent).toBe(gateway.root);
        });

        it('should handle object with non-existent parent', async () => {
            const modelData: ModelSchema = {
                id: 'model-1',
                entityType: 'model',
                name: 'Test Model',
                visible: true,
                uri: 'test.glb',
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                loaded: false,
                parentId: 'non-existent',
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData);
            const model = findEntity(gateway, modelData);
            expect(model).toBeDefined();
            expect(model?.parent).toBe(gateway.root);
        });
    });

    describe('_applyModel', () => {
        it('should handle model with undefined properties', async () => {
            const modelData: Partial<ModelSchema> & {
                id: string;
                entityType: string;
            } = {
                id: 'model-1',
                entityType: 'model',
                name: null as unknown as string,
                visible: null as unknown as boolean,
                position: null as unknown as {
                    x: number;
                    y: number;
                    z: number;
                },
                rotation: null as unknown as {
                    x: number;
                    y: number;
                    z: number;
                },
                scale: null as unknown as { x: number; y: number; z: number },
                material: null as unknown as { color: string },
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData as ModelSchema);
            const model = findEntity(gateway, modelData);
            expect(model).toBeDefined();
        });

        it('should handle model with null properties', async () => {
            const modelData: Partial<ModelSchema> & {
                id: string;
                entityType: string;
            } = {
                id: 'model-1',
                entityType: 'model',
                name: null as unknown as string,
                visible: null as unknown as boolean,
                position: null as unknown as {
                    x: number;
                    y: number;
                    z: number;
                },
                rotation: null as unknown as {
                    x: number;
                    y: number;
                    z: number;
                },
                scale: null as unknown as { x: number; y: number; z: number },
                uri: null as unknown as string,
                loaded: null as unknown as boolean,
                material: null as unknown as { color: string },
            };

            const gateway = makeGateway();
            await addEntity(gateway, modelData as ModelSchema);
            const model = findEntity(gateway, modelData);
            expect(model).toBeDefined();
        });
    });

    describe('_applyPrimitive', () => {
        it('should handle primitive with undefined properties', async () => {
            const primitiveData: Partial<PrimitiveSchema> & {
                id: string;
                entityType: string;
            } = {
                id: 'primitive-1',
                entityType: 'primitive',
                name: undefined,
                visible: undefined,
                position: undefined,
                rotation: undefined,
                scale: undefined,
                geometry: undefined,
                material: undefined,
            };

            const gateway = makeGateway();
            await addEntity(gateway, primitiveData as PrimitiveSchema);
            const primitive = findEntity(gateway, primitiveData);
            expect(primitive).toBeDefined();
        });

        it('should make the primitive hittable through a mesh collider', async () => {
            const gateway = makeGateway();
            const primitive = (await addEntity(gateway, {
                id: 'primitive-1',
                entityType: 'primitive',
                geometry: {
                    name: 'box',
                    width: 1,
                    height: 1,
                    depth: 1,
                },
            } as PrimitiveSchema)) as DIVENode;

            const hits = castAt(primitive, new Vector3(0, 0.5, 10));

            expect(hits).toHaveLength(1);
            expect(hits[0].object).toBe(primitive);
            expect(hits[0].distance).toBeCloseTo(9.5);
        });

        it('should handle primitive with null properties', async () => {
            const primitiveData: Partial<PrimitiveSchema> & {
                id: string;
                entityType: string;
            } = {
                id: 'primitive-1',
                entityType: 'primitive',
                name: null as unknown as string,
                visible: null as unknown as boolean,
                position: null as unknown as {
                    x: number;
                    y: number;
                    z: number;
                },
                rotation: null as unknown as {
                    x: number;
                    y: number;
                    z: number;
                },
                scale: null as unknown as { x: number; y: number; z: number },
                geometry: null as unknown as {
                    name: 'box';
                    width: number;
                    height: number;
                    depth: number;
                },
                material: null as unknown as { color: string },
            };

            const gateway = makeGateway();
            await addEntity(gateway, primitiveData as PrimitiveSchema);
            const primitive = findEntity(gateway, primitiveData);
            expect(primitive).toBeDefined();
        });
    });

    describe('removing a primitive', () => {
        it('should handle non-existent primitive', () => {
            const primitiveData: PrimitiveSchema = {
                id: 'non-existent-primitive',
                entityType: 'primitive',
                name: 'Test Primitive',
                visible: true,
                geometry: { name: 'box', width: 1, height: 1, depth: 1 },
                position: { x: 1, y: 2, z: 3 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
            };

            const gateway = makeGateway();
            gateway.removeEntity(primitiveData);
            expect(spyConsoleWarn).toHaveBeenCalled();
            expect(spyConsoleWarn).toHaveBeenCalledWith(
                'EngineGateway.removeEntity: Object with id non-existent-primitive not found',
            );
        });
    });

    describe('engine control', () => {
        const makeControllable = () => {
            const clock = {
                hasTicker: vi.fn(() => false),
                addTicker: vi.fn(),
            };
            const startAsync = vi.fn().mockResolvedValue(undefined);
            const gateway = new EngineGateway({
                scene: { root: new DIVERoot() },
                clock,
                startAsync,
            } as unknown as DIVE);
            return { gateway, clock, startAsync };
        };

        it('should start the engine', async () => {
            const { gateway, startAsync } = makeControllable();

            await gateway.startRendering();

            expect(startAsync).toHaveBeenCalledTimes(1);
        });

        it('should add a ticker the clock does not have yet', () => {
            const { gateway, clock } = makeControllable();
            const ticker = { tick: vi.fn() };

            gateway.registerTicker(ticker as never);

            expect(clock.addTicker).toHaveBeenCalledWith(ticker);
        });

        it('should not add a ticker twice', () => {
            // MOVE_CAMERA registers the animation system on every call, so the
            // guard is what keeps one ticker from running several times
            const { gateway, clock } = makeControllable();
            clock.hasTicker.mockReturnValue(true);
            const ticker = { tick: vi.fn() };

            gateway.registerTicker(ticker as never);

            expect(clock.addTicker).not.toHaveBeenCalled();
        });
    });

    /**
     * Group links are a state-level concept: the engine only knows that some node
     * carries a `MultiLineComponent`. The knowledge that a member gets a line from
     * its parent's origin lives in the gateway, so it is tested here rather than in
     * a component test.
     */
    describe('group links', () => {
        let gateway: EngineGateway;

        beforeEach(() => {
            vi.clearAllMocks();
            loadAsset.mockImplementation(loadEmptyAsset);
            gateway = makeBareGateway();
        });

        const linesOf = (id: string): GroupLinksComponent =>
            (
                gateway.findEntity({ id, entityType: 'group' }) as DIVENode
            ).requireComponent(GroupLinksComponent);

        it('should give a group nothing but its links component', () => {
            return addEntity(gateway, groupSchema('g')).then(() => {
                const group = gateway.findEntity({
                    id: 'g',
                    entityType: 'group',
                }) as DIVENode;

                // no group-aware component exists in the engine at all
                expect(group.components).toHaveLength(1);
                expect(group.components[0]).toBeInstanceOf(GroupLinksComponent);
            });
        });

        it('should draw no line while the group is empty', async () => {
            await addEntity(gateway, groupSchema('g'));

            expect(linesOf('g').lineCount).toBe(0);
        });

        it('should add a line when a member is parented in', async () => {
            await addEntity(gateway, groupSchema('g'));
            await addEntity(gateway, modelSchema('m', 'g'));

            expect(linesOf('g').lineCount).toBe(1);
        });

        it('should not draw a link into a camera icon', async () => {
            /** the icon is a line component too, but not the group's links */
            await addEntity(gateway, cameraSchema('c'));
            const icon = (
                gateway.findEntity({
                    id: 'c',
                    entityType: 'camera',
                }) as DIVENode
            ).requireComponent(MultiLineComponent);
            const member = (await addEntity(
                gateway,
                modelSchema('m', 'c'),
            )) as DIVENode;

            expect(icon.hasLineFor(member)).toBe(false);
        });

        it('should not add a line for a member of a plain node', async () => {
            // a model has no line component, so nothing is drawn towards its children
            await addEntity(gateway, modelSchema('parent', null));
            await addEntity(gateway, modelSchema('child', 'parent'));

            expect(() =>
                (
                    gateway.findEntity({
                        id: 'parent',
                        entityType: 'model',
                    }) as DIVENode
                ).requireComponent(MultiLineComponent),
            ).toThrow();
        });

        it('should drop the line when a member is moved to the root', async () => {
            await addEntity(gateway, groupSchema('g'));
            await addEntity(gateway, modelSchema('m', 'g'));

            await gateway.updateEntity({
                id: 'm',
                entityType: 'model',
                parentId: null,
            });

            expect(linesOf('g').lineCount).toBe(0);
        });

        it('should move the line when a member changes group', async () => {
            await addEntity(gateway, groupSchema('a'));
            await addEntity(gateway, groupSchema('b'));
            await addEntity(gateway, modelSchema('m', 'a'));

            await gateway.updateEntity({
                id: 'm',
                entityType: 'model',
                parentId: 'b',
            });

            expect(linesOf('a').lineCount).toBe(0);
            expect(linesOf('b').lineCount).toBe(1);
        });

        it('should drop the line when a member is deleted', async () => {
            await addEntity(gateway, groupSchema('g'));
            await addEntity(gateway, modelSchema('m', 'g'));

            gateway.removeEntity({ id: 'm', entityType: 'model' });

            expect(linesOf('g').lineCount).toBe(0);
        });

        it('should follow a member that is repositioned by a patch', async () => {
            /**
             * the full chain: a patch moves the node, the node reports it, and the
             * report redraws the line. The gateway no longer has to remember to.
             */
            await addEntity(gateway, groupSchema('g'));
            const schema = modelSchema('m', 'g');
            const member = (await addEntity(gateway, schema))!;

            const registry = new EntityRegistry();
            registry.register(
                schema,
                member,
                watchEntity(member, schema, { registry, dispatch: vi.fn() }),
            );

            const setLine = vi.spyOn(linesOf('g'), 'setLineFor');

            await gateway.updateEntity({
                id: 'm',
                entityType: 'model',
                position: { x: 5, y: 0, z: 0 },
            });

            expect(setLine).toHaveBeenCalled();
        });

        it('should toggle link visibility through the group schema', async () => {
            await addEntity(gateway, groupSchema('g'));
            await addEntity(gateway, modelSchema('m', 'g'));

            await gateway.updateEntity({
                id: 'g',
                entityType: 'group',
                linksVisible: false,
            });

            expect(linesOf('g').lines.visible).toBe(false);
        });

        describe('a member that leaves without the gateway', () => {
            /**
             * the group listens for childremoved, so it drops the link whichever way
             * a member goes, including a re-parent straight through the engine
             */

            it('should lose its line when re-parented straight through three', async () => {
                await addEntity(gateway, groupSchema('g'));
                const member = (await addEntity(
                    gateway,
                    modelSchema('m', 'g'),
                )) as DIVENode;
                expect(linesOf('g').lineCount).toBe(1);

                // no gateway, no action: three's own re-parenting
                gateway.root.attach(member);

                expect(linesOf('g').lineCount).toBe(0);
                expect(linesOf('g').hasLineFor(member)).toBe(false);
            });

            it('should lose its line when removed straight through three', async () => {
                await addEntity(gateway, groupSchema('g'));
                const member = (await addEntity(
                    gateway,
                    modelSchema('m', 'g'),
                )) as DIVENode;

                member.removeFromParent();

                expect(linesOf('g').lineCount).toBe(0);
            });

            it('should keep the lines of the members that stayed', async () => {
                await addEntity(gateway, groupSchema('g'));
                const leaving = (await addEntity(
                    gateway,
                    modelSchema('leaving', 'g'),
                )) as DIVENode;
                await addEntity(gateway, modelSchema('staying', 'g'));

                gateway.root.attach(leaving);

                expect(linesOf('g').lineCount).toBe(1);
            });

            it('should not mind a component being detached', async () => {
                // components travel through childremoved as well, and never had a line
                await addEntity(gateway, groupSchema('g'));
                await addEntity(gateway, modelSchema('m', 'g'));
                const group = gateway.findEntity({
                    id: 'g',
                    entityType: 'group',
                }) as DIVENode;
                const lines = linesOf('g');

                group.removeComponent(lines);

                expect(lines.lineCount).toBe(1);
            });
        });

        it('should forget every scene object on dispose', async () => {
            /**
             * there is no line bookkeeping left to forget here — the line component
             * owns which member each line belongs to
             */
            const group = groupSchema('g');
            await addEntity(gateway, group);

            gateway.dispose();

            expect(gateway.findEntity(group)).toBeUndefined();
        });
    });

    describe('scene settings', () => {
        beforeEach(() => {
            loadAsync.mockClear();
        });

        it('reads every property off the scene', async () => {
            const { gateway, scene } = makeSceneGateway({
                background: '#112233',
                displayFloor: false,
                displayGrid: true,
            });
            scene.name = 'Scene';
            scene.root.floor.setColor('#abcdef');
            await scene.setImageBasedLight({});

            expect(gateway.readSceneSettings()).toEqual({
                name: 'Scene',
                background: '#112233',
                backgroundColor: '#112233',
                imageBasedLight: { image: null, rotation: 0, intensity: 1 },
                gridEnabled: true,
                floorEnabled: false,
                floorColor: '#abcdef',
            });
        });

        it('writes every property, grid included', async () => {
            const { gateway } = makeSceneGateway();

            await gateway.applySceneSettings({
                name: 'New',
                gridEnabled: true,
                floorEnabled: true,
                floorColor: 0x00ff00,
            });

            expect(gateway.readSceneSettings()).toMatchObject({
                name: 'New',
                gridEnabled: true,
                floorEnabled: true,
                floorColor: '#00ff00',
            });
        });

        it('leaves out what the patch does not carry', async () => {
            const { gateway } = makeSceneGateway({
                background: '#112233',
                displayFloor: true,
                displayGrid: true,
            });
            const before = gateway.readSceneSettings();

            await gateway.applySceneSettings({ name: 'Only the name' });

            expect(gateway.readSceneSettings()).toEqual({
                ...before,
                name: 'Only the name',
            });
        });

        describe('background', () => {
            it('round-trips a colour and mirrors it into backgroundColor', async () => {
                const { gateway } = makeSceneGateway();

                await gateway.applySceneSettings({ background: '#ff0000' });

                expect(gateway.readSceneSettings()).toMatchObject({
                    background: '#ff0000',
                    backgroundColor: '#ff0000',
                });
            });

            it.each([null, 'transparent'])(
                'round-trips %s as transparent',
                async (background) => {
                    const { gateway } = makeSceneGateway({
                        background: '#ff0000',
                    });

                    await gateway.applySceneSettings({ background });

                    expect(gateway.readSceneSettings()).toMatchObject({
                        background: null,
                        backgroundColor: 'transparent',
                    });
                },
            );

            it('round-trips an image URL with its rotation', async () => {
                const { gateway } = makeSceneGateway();

                await gateway.applySceneSettings({
                    background: { image: 'panorama.jpg', rotation: 1 },
                });

                expect(gateway.readSceneSettings()).toMatchObject({
                    background: { image: 'panorama.jpg', rotation: 1 },
                    backgroundColor: 'transparent',
                });
            });

            it('still takes the deprecated backgroundColor', async () => {
                const { gateway } = makeSceneGateway();

                await gateway.applySceneSettings({ backgroundColor: 0x00ff00 });

                expect(gateway.readSceneSettings()).toMatchObject({
                    background: '#00ff00',
                    backgroundColor: '#00ff00',
                });
            });

            it.each([
                ['a colour', '#0000ff', '#0000ff'],
                ['transparent', null, null],
            ])(
                'prefers background over backgroundColor with %s',
                async (_, background, expected) => {
                    const { gateway } = makeSceneGateway();

                    await gateway.applySceneSettings({
                        background,
                        backgroundColor: '#ff0000',
                    });

                    expect(gateway.readSceneSettings().background).toBe(
                        expected,
                    );
                },
            );
        });

        describe('while an image is loading', () => {
            it('exports the default light before it has loaded', () => {
                const release = holdNextLoad();
                const { gateway } = makeSceneGateway();

                expect(gateway.readSceneSettings().imageBasedLight).toEqual({
                    image: null,
                    rotation: 0,
                    intensity: 1,
                });
                release();
            });

            it('exports the requested light during a swap', async () => {
                const { gateway, scene } = makeSceneGateway({
                    imageBasedLight: { image: 'old.hdr' },
                });
                await scene.setImageBasedLight({});
                const release = holdNextLoad();

                const swap = gateway.applySceneSettings({
                    imageBasedLight: { image: 'new.hdr', rotation: 2 },
                });

                expect(gateway.readSceneSettings().imageBasedLight).toEqual({
                    image: 'new.hdr',
                    rotation: 2,
                    intensity: 1,
                });
                release();
                await swap;
            });

            it('exports the requested background before it has loaded', async () => {
                const { gateway } = makeSceneGateway({ background: '#ff0000' });
                const release = holdNextLoad();

                const load = gateway.applySceneSettings({
                    background: { image: 'panorama.jpg', rotation: 1 },
                });

                expect(gateway.readSceneSettings()).toMatchObject({
                    background: { image: 'panorama.jpg', rotation: 1 },
                    backgroundColor: 'transparent',
                });
                release();
                await load;
            });
        });

        describe('image based light', () => {
            it('round-trips URL, rotation and intensity', async () => {
                const { gateway } = makeSceneGateway();

                await gateway.applySceneSettings({
                    imageBasedLight: {
                        image: 'studio.hdr',
                        rotation: 1,
                        intensity: 2,
                    },
                });

                expect(gateway.readSceneSettings().imageBasedLight).toEqual({
                    image: 'studio.hdr',
                    rotation: 1,
                    intensity: 2,
                });
            });

            it('round-trips off as null', async () => {
                const { gateway } = makeSceneGateway();

                await gateway.applySceneSettings({ imageBasedLight: null });

                expect(gateway.readSceneSettings().imageBasedLight).toBeNull();
            });

            it('exports the bundled default HDR without its URL', async () => {
                const { gateway, scene } = makeSceneGateway();
                // the constructor's default load
                await scene.setImageBasedLight({});

                expect(gateway.readSceneSettings().imageBasedLight).toEqual({
                    image: null,
                    rotation: 0,
                    intensity: 1,
                });
            });

            it('restores the bundled default HDR from a null image', async () => {
                const { gateway, scene } = makeSceneGateway({
                    imageBasedLight: { image: 'studio.hdr' },
                });

                await gateway.applySceneSettings({
                    imageBasedLight: { image: null, rotation: 0, intensity: 1 },
                });

                expect(scene.imageBasedLight?.image).toBe(
                    DIVEImageBasedLightDefaultSettings.image,
                );
            });

            it('keeps the image when a patch only rotates', async () => {
                const { gateway } = makeSceneGateway({
                    imageBasedLight: { image: 'studio.hdr' },
                });

                await gateway.applySceneSettings({
                    imageBasedLight: { rotation: 2 },
                });

                expect(gateway.readSceneSettings().imageBasedLight).toEqual({
                    image: 'studio.hdr',
                    rotation: 2,
                    intensity: 1,
                });
            });

            it('leaves the light alone when the state does not carry it', async () => {
                const { gateway, scene } = makeSceneGateway({
                    imageBasedLight: { image: 'studio.hdr' },
                });
                await scene.setImageBasedLight({});

                await gateway.applySceneSettings({ name: 'Renamed' });

                expect(
                    gateway.readSceneSettings().imageBasedLight,
                ).toMatchObject({
                    image: 'studio.hdr',
                });
            });
        });
    });

    describe('picking through the collider raycaster', () => {
        let gateway: EngineGateway;
        let scene: DIVEScene;
        let camera: PerspectiveCamera;

        beforeEach(() => {
            ({ gateway, scene } = makeSceneGateway());
            camera = new PerspectiveCamera(50, 1, 0.1, 100);
            camera.position.set(0, 1, 10);
            camera.lookAt(0, 1, 0);
            camera.updateMatrixWorld(true);
        });

        /** one entity of each kind, side by side, all facing the camera */
        const compose = async (): Promise<Record<string, DIVENode>> => {
            const model = await addEntity(gateway, {
                ...modelSchema('model', null),
                position: { x: -3, y: 0, z: 0 },
            });
            const primitive = await addEntity(gateway, {
                id: 'primitive',
                entityType: 'primitive',
                name: 'primitive',
                visible: true,
                geometry: { name: 'box', width: 1, height: 1, depth: 1 },
                position: { x: -1, y: 0, z: 0 },
                rotation: { x: 0, y: 0, z: 0 },
                scale: { x: 1, y: 1, z: 1 },
                parentId: null,
            } as PrimitiveSchema);
            const viewCamera = await addEntity(gateway, {
                ...cameraSchema('camera'),
                position: { x: 1, y: 1, z: 0 },
                target: { x: 1, y: 1, z: 10 },
            });
            const light = await addEntity(gateway, {
                id: 'light',
                entityType: 'light',
                type: 'point',
                name: 'light',
                visible: true,
                position: { x: 3, y: 1, z: 0 },
                intensity: 1,
                enabled: true,
                color: '#ffffff',
                parentId: null,
            } as LightSchema);

            return {
                model: model as DIVENode,
                primitive: primitive as DIVENode,
                camera: viewCamera as DIVENode,
                light: light as DIVENode,
            };
        };

        /** what a click on the pixel showing the point x, y picks */
        const pickAt = (x: number, y: number): Object3D[] => {
            scene.updateMatrixWorld(true);
            const ndc = new Vector3(x, y, 0).project(camera);
            const raycaster = new DIVERaycaster();
            raycaster.setFromCamera(new Vector2(ndc.x, ndc.y), camera);
            raycaster.layers.mask = PRODUCT_LAYER_MASK | PROXY_LAYER_MASK;

            return raycaster.intersectObject(scene).map((hit) => hit.object);
        };

        it('should pick the node of every kind of entity', async () => {
            const nodes = await compose();

            // the model's box and the primitive stand on their origin
            expect(pickAt(-3, 0.5)).toEqual([nodes.model]);
            expect(pickAt(-1, 0.5)).toEqual([nodes.primitive]);
            expect(pickAt(1, 1)).toEqual([nodes.camera]);
            expect(pickAt(3, 1)).toEqual([nodes.light]);
        });

        it('should pick the light where its bulb is drawn', async () => {
            const nodes = await compose();

            expect(pickAt(3.08, 1)).toEqual([nodes.light]);
            expect(pickAt(3, 1.08)).toEqual([nodes.light]);
            expect(pickAt(3.15, 1)).toEqual([]);
        });

        it('should pick nothing where no entity is', async () => {
            await compose();

            expect(pickAt(0, 3)).toEqual([]);
        });

        it('should not pick a hidden entity', async () => {
            const nodes = await compose();

            for (const node of Object.values(nodes)) node.setVisibility(false);

            expect(pickAt(-3, 0.5)).toEqual([]);
            expect(pickAt(-1, 0.5)).toEqual([]);
            expect(pickAt(1, 1)).toEqual([]);
            expect(pickAt(3, 1)).toEqual([]);
        });

        it('should pick a member of a group, never the group itself', async () => {
            const group = await addEntity(gateway, {
                ...groupSchema('group'),
                position: { x: 0, y: 0, z: 0 },
            } as GroupSchema);
            const model = await addEntity(gateway, {
                ...modelSchema('model', 'group'),
                position: { x: 0, y: 0, z: 0 },
            });

            expect(pickAt(0, 0.5)).toEqual([model]);
            expect(group).toBeDefined();
        });

        it('should not pick the members of a hidden group', async () => {
            const group = (await addEntity(
                gateway,
                groupSchema('group'),
            )) as DIVENode;
            await addEntity(gateway, {
                ...modelSchema('model', 'group'),
                position: { x: 0, y: 0, z: 0 },
            });

            group.setVisibility(false);

            expect(pickAt(0, 0.5)).toEqual([]);
        });
    });

    describe('views', () => {
        /** a gateway whose engine hands out views, as DIVE does */
        const makeViewGateway = (): {
            gateway: EngineGateway;
            createView: ReturnType<typeof vi.fn>;
            disposals: ReturnType<typeof vi.fn>[];
        } => {
            const root = new DIVERoot();
            roots.push(root);
            const disposals: ReturnType<typeof vi.fn>[] = [];
            const createView = vi.fn(() => {
                const dispose = vi.fn();
                disposals.push(dispose);
                return { element: document.createElement('div'), dispose };
            });
            const gateway = new EngineGateway({
                scene: { root },
                createView,
            } as unknown as DIVE);
            return { gateway, createView, disposals };
        };

        it('creates a view that looks through the camera entity', async () => {
            const { gateway, createView } = makeViewGateway();
            await addEntity(gateway, cameraSchema('c'));

            const view = gateway.createView({ camera: 'c' });

            expect(view).toBe(createView.mock.results[0].value);
            const { camera } = createView.mock.calls[0][0];
            expect(camera.owner).toBe(findEntity(gateway, cameraSchema('c')));
        });

        it('passes on what the view takes besides the camera', async () => {
            const { gateway, createView } = makeViewGateway();
            await addEntity(gateway, cameraSchema('c'));

            gateway.createView({
                camera: 'c',
                transparent: true,
                resolution: { width: 320, height: 180 },
            });

            expect(createView.mock.calls[0][0]).toMatchObject({
                transparent: true,
                resolution: { width: 320, height: 180 },
            });
            expect(createView.mock.calls[0][0]).not.toHaveProperty('layer');
        });

        it('shows the editor layers when asked to', async () => {
            const { gateway, createView } = makeViewGateway();
            await addEntity(gateway, cameraSchema('c'));

            gateway.createView({ camera: 'c', layer: 'EDITOR' });

            expect(createView.mock.calls[0][0].camera.camera.layers.mask).toBe(
                PerspectiveCameraComponent.EDITOR_VIEW_LAYER_MASK,
            );
        });

        it('looks at the target of the camera, through the live layers unless told otherwise', async () => {
            const { gateway, createView } = makeViewGateway();
            await addEntity(gateway, cameraSchema('c'));

            gateway.createView({ camera: 'c' });

            const lens = createView.mock.calls[0][0].camera;
            const node = findEntity(gateway, cameraSchema('c'))!;
            node.updateWorldMatrix(true, true);
            const direction = lens.camera.getWorldDirection(new Vector3());

            // from 0/0/5 towards the origin
            expect(direction.x).toBeCloseTo(0);
            expect(direction.y).toBeCloseTo(0);
            expect(direction.z).toBeCloseTo(-1);
            expect(lens.camera.layers.mask).toBe(
                PerspectiveCameraComponent.LIVE_VIEW_LAYER_MASK,
            );
        });

        it('gives every view of one camera a lens of its own', async () => {
            const { gateway, createView } = makeViewGateway();
            await addEntity(gateway, cameraSchema('c'));

            gateway.createView({ camera: 'c' });
            gateway.createView({ camera: 'c' });

            expect(createView.mock.calls[0][0].camera).not.toBe(
                createView.mock.calls[1][0].camera,
            );
        });

        it('refuses anything that is no camera', async () => {
            const { gateway } = makeViewGateway();
            await addEntity(gateway, groupSchema('g'));

            expect(() => gateway.createView({ camera: 'g' })).toThrow(
                'is no camera',
            );
            expect(() => gateway.createView({ camera: 'missing' })).toThrow(
                'is no camera',
            );
        });

        it('takes the lens away when the view is disposed', async () => {
            const { gateway, disposals } = makeViewGateway();
            await addEntity(gateway, cameraSchema('c'));
            const view = gateway.createView({ camera: 'c' });
            const node = findEntity(gateway, cameraSchema('c')) as DIVENode;

            view.dispose();
            view.dispose();

            expect(disposals[0]).toHaveBeenCalledTimes(2);
            expect(
                node.getComponent(PerspectiveCameraComponent),
            ).toBeUndefined();
        });

        it('disposes the views of a camera that is deleted', async () => {
            const { gateway, disposals } = makeViewGateway();
            await addEntity(gateway, cameraSchema('a'));
            await addEntity(gateway, cameraSchema('b'));
            gateway.createView({ camera: 'a' });
            gateway.createView({ camera: 'b' });

            gateway.removeEntity(cameraSchema('a'));

            expect(disposals[0]).toHaveBeenCalled();
            expect(disposals[1]).not.toHaveBeenCalled();
        });

        it('disposes every view on dispose', async () => {
            const { gateway, disposals } = makeViewGateway();
            await addEntity(gateway, cameraSchema('a'));
            await addEntity(gateway, cameraSchema('b'));
            gateway.createView({ camera: 'a' });
            gateway.createView({ camera: 'b' });

            gateway.dispose();

            disposals.forEach((dispose) => expect(dispose).toHaveBeenCalled());
        });
    });
});
