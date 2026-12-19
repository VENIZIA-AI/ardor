import 'reflect-metadata';

import AutoArtifacts from '@venizia/ignis-boot/auto';
import { HTTP } from '@venizia/ignis-helpers/common';
import { BindingScopes, getError } from '@venizia/ignis-inversion';

import {
  BaseArdorApplication,
  CoreBindings,
  type IApplicationInfo,
  type IDataProvider,
  type IResponseSchema,
  type TArtifactIndexInput,
} from '@venizia/ardor';

import { IPCDataProvider } from '#src/provider';

// --- the schemas: `send` types the data a schema checked, and a zod schema would do the same.
interface IDrink {
  id: number;
  name: string;
}

const isDrink = (value: unknown): value is IDrink => {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'number' &&
    'name' in value &&
    typeof value.name === 'string'
  );
};

const isDrinkList = (value: unknown): value is IDrink[] => {
  return Array.isArray(value) && value.every(isDrink);
};

const isSession = (value: unknown): value is { userId: number } => {
  return (
    typeof value === 'object' &&
    value !== null &&
    'userId' in value &&
    typeof value.userId === 'number'
  );
};

const schemaOf = <TValue>(opts: {
  name: string;
  isValid: (value: unknown) => value is TValue;
}): IResponseSchema<TValue> => {
  return {
    parse: (data) => {
      if (!opts.isValid(data)) {
        throw getError({ message: `[ipc] the answer is not a ${opts.name}` });
      }

      return data;
    },
  };
};

class Application extends BaseArdorApplication {
  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  getAppInfo(): IApplicationInfo {
    return { name: 'ipc-example', version: '0.0.0', description: 'ARDOR over an IPC transport' };
  }

  // The one line that replaces the default data provider with the IPC one.
  bindContext(): void {
    this.bind({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
      .toProvider(IPCDataProvider)
      .setScope(BindingScopes.SINGLETON);
  }
}

const run = async (): Promise<void> => {
  const application = new Application();

  await application.start();

  const dataProvider = application.get<IDataProvider>({
    key: CoreBindings.DEFAULT_REST_DATA_PROVIDER,
  });

  const [page, list, one, login] = await Promise.all([
    // The reason to override `request()`: a react-admin method reaches the transport too.
    dataProvider.getList('products', {
      pagination: { page: 1, perPage: 10 },
      sort: { field: 'id', order: 'ASC' },
      filter: {},
    }),
    dataProvider.send({
      resource: 'products',
      params: { method: HTTP.Methods.GET },
      schema: schemaOf({ name: 'drink list', isValid: isDrinkList }),
    }),
    dataProvider.getOne<IDrink>('products', { id: 2 }),
    dataProvider.send({
      resource: 'auth/login',
      params: { method: HTTP.Methods.POST, payload: { data: { username: 'barista' } } },
      schema: schemaOf({ name: 'session', isValid: isSession }),
    }),
  ]);

  console.log(
    `[ipc] ${list.data.length} products over IPC; product #2 is ${one.data.name}; login -> userId ${login.data.userId}; getList total ${page.total}`,
  );

  try {
    await dataProvider.send({ resource: 'nope', params: { method: HTTP.Methods.GET } });
  } catch (error) {
    console.log(`[ipc] unknown command rejected as expected: ${JSON.stringify(error)}`);
  }

  if (
    list.data.length !== 3 ||
    one.data.name !== 'Latte' ||
    login.data.userId !== 7 ||
    page.total !== 3
  ) {
    console.error('[ipc] FAILED - unexpected data');
    process.exit(1);
  }

  console.log('[ipc] OK');
};

if (import.meta.main) {
  await run();
}
