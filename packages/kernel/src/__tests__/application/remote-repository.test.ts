import 'reflect-metadata';

import { describe, expect, test } from 'bun:test';
import { BindingKey, inject } from '@venizia/ignis-inversion';

import { DiscoveringTestApplication } from './test-application.ts';
import { datasource, repository, RepositoryTypes } from '#src/artifact/metadata';
import { HTTPDataSource, HTTPRepository } from '#src/repository/index';
import type { IApplicationInfo } from '#src/common/index';

@datasource()
class CatalogDataSource extends HTTPDataSource {
  constructor() {
    super({ baseURL: 'http://127.0.0.1:1' });
  }
}

@repository({ type: RepositoryTypes.REMOTE, dataSource: CatalogDataSource })
class ProductRepository extends HTTPRepository<{ id: string }> {
  constructor(dataSource: CatalogDataSource) {
    super({ dataSource, resource: 'products' });
  }
}

class LedgerDataSource extends HTTPDataSource {
  constructor() {
    super({ baseURL: 'http://127.0.0.1:1' });
  }
}

@repository({ type: RepositoryTypes.REMOTE, dataSource: LedgerDataSource })
class EntryRepository extends HTTPRepository<{ id: string }> {
  constructor(dataSource: LedgerDataSource) {
    super({ dataSource, resource: 'entries' });
  }
}

class ArchiveDataSource extends HTTPDataSource {
  constructor() {
    super({ baseURL: 'http://127.0.0.1:1' });
  }
}

// Registered by hand below, so no key is recorded yet when this class is decorated.
@repository({ type: RepositoryTypes.REMOTE, dataSource: ArchiveDataSource })
class ArchiveRepository extends HTTPRepository<{ id: string }> {
  constructor(@inject({ target: ArchiveDataSource }) dataSource: ArchiveDataSource) {
    super({ dataSource, resource: 'archive' });
  }
}

// `Zv` stands for what a minifier renames a datasource to; its key stays pinned to the source name.
@datasource({ binding: { namespace: 'datasources', key: 'PinnedDataSource' } })
class Zv extends HTTPDataSource {
  constructor() {
    super({ baseURL: 'http://127.0.0.1:1' });
  }
}

@repository({ type: RepositoryTypes.REMOTE, dataSource: Zv })
class PinnedRepository extends HTTPRepository<{ id: string }> {
  constructor(dataSource: Zv) {
    super({ dataSource, resource: 'pinned' });
  }
}

@repository({ type: RepositoryTypes.REMOTE, dataSource: Zv })
class PinnedByTargetRepository extends HTTPRepository<{ id: string }> {
  constructor(@inject({ target: Zv }) dataSource: Zv) {
    super({ dataSource, resource: 'pinned-by-target' });
  }
}

class RemoteApplication extends DiscoveringTestApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'remote', version: '1.0.0', description: 'REMOTE repositories' };
  }

  bindContext(): void {
    this.dataSource(LedgerDataSource);
    this.dataSource(ArchiveDataSource);
  }
}

const started = async () => {
  const application = new RemoteApplication();
  await application.start();

  return application;
};

describe('a REMOTE repository', () => {
  test('is discovered with its datasource, and the datasource is injected', async () => {
    const result = await started();
    const products = result.get<ProductRepository>({
      key: BindingKey.build<ProductRepository>({ key: 'repositories.ProductRepository' }),
    });

    expect(products).toBeInstanceOf(ProductRepository);
    expect(products.dataSource).toBeInstanceOf(CatalogDataSource);
  });

  test('is a singleton, like every discovered artifact', async () => {
    const application = await started();

    expect(
      application.get({
        key: BindingKey.build<unknown>({ key: 'repositories.ProductRepository' }),
      }),
    ).toBe(
      application.get({
        key: BindingKey.build<unknown>({ key: 'repositories.ProductRepository' }),
      }),
    );
  });

  test('takes a datasource registered by hand when it has no @inject', async () => {
    const result = await started();
    const entries = result.get<EntryRepository>({
      key: BindingKey.build<EntryRepository>({ key: 'repositories.EntryRepository' }),
    });

    expect(entries.dataSource).toBeInstanceOf(LedgerDataSource);
  });

  test('accepts @inject({ target }) naming a datasource registered by hand', async () => {
    const result = await started();
    const archive = result.get<ArchiveRepository>({
      key: BindingKey.build<ArchiveRepository>({ key: 'repositories.ArchiveRepository' }),
    });

    expect(archive.dataSource).toBeInstanceOf(ArchiveDataSource);
  });

  test('resolves a datasource with a pinned key through @inject({ target }), whatever its class name', async () => {
    const result = await started();
    const pinned = result.get<PinnedByTargetRepository>({
      key: BindingKey.build<PinnedByTargetRepository>({
        key: 'repositories.PinnedByTargetRepository',
      }),
    });

    expect(pinned.dataSource).toBeInstanceOf(Zv);
  });

  // Kernel 0.2.1-2 asked for `datasources.Zv`, built from the class name at decoration. From
  // 0.2.1-3 `@repository` records the datasource class too, and inversion reads its key first.
  test('resolves a datasource with a pinned key without @inject, whatever its class name', async () => {
    const result = await started();
    const pinned = result.get<PinnedRepository>({
      key: BindingKey.build<PinnedRepository>({ key: 'repositories.PinnedRepository' }),
    });

    expect(pinned.dataSource).toBeInstanceOf(Zv);
  });
});
