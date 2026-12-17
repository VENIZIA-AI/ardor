import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { ForeignStylesheets } from '../../remote';
import { ForeignAttributes } from '../../wire';
import { registerDom, unregisterDom } from './dom.helper';

function listSheets(opts: { href: string }) {
  return document.head.querySelectorAll(`link[rel="stylesheet"][href="${opts.href}"]`);
}

function publish(opts: { name: string; expose: string; urls?: string[] }) {
  Reflect.set(window, `css__${opts.name}__${opts.expose}`, opts.urls);
}

function tick() {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('ForeignStylesheets', () => {
  beforeAll(() => {
    registerDom({ stylesheetsLoad: true });
  });

  afterAll(async () => {
    await unregisterDom();
  });

  afterEach(() => {
    document.documentElement.removeAttribute('class');
    document.documentElement.removeAttribute('data-theme');
    document.body.replaceChildren();
  });

  test('adds the links once for two attachments and removes them when the last one detaches', async () => {
    publish({ name: 'shared', expose: './app', urls: ['/shared.css'] });
    const first = new ForeignStylesheets({ name: 'shared', expose: './app' });
    const second = new ForeignStylesheets({ name: 'shared', expose: './app' });

    await first.attach({ container: document.body.appendChild(document.createElement('div')) });
    await second.attach({ container: document.body.appendChild(document.createElement('div')) });

    expect(listSheets({ href: '/shared.css' }).length).toBe(1);
    expect(ForeignStylesheets.holders({ name: 'shared', expose: './app' })).toBe(2);

    first.detach();
    expect(listSheets({ href: '/shared.css' }).length).toBe(1);
    expect(ForeignStylesheets.holders({ name: 'shared', expose: './app' })).toBe(1);

    second.detach();
    expect(listSheets({ href: '/shared.css' }).length).toBe(0);
    expect(ForeignStylesheets.holders({ name: 'shared', expose: './app' })).toBe(0);
  });

  test('sets the scope attribute on the mount element and the portal container, not on the container', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    const stylesheets = new ForeignStylesheets({ name: 'scoped', expose: './app' });

    const attachment = await stylesheets.attach({ container });
    const portalHost = attachment.portalContainer.parentElement;

    expect(attachment.mountElement.getAttribute(ForeignAttributes.SCOPE)).toBe('scoped');
    expect(attachment.portalContainer.getAttribute(ForeignAttributes.SCOPE)).toBe('scoped');
    expect(container.hasAttribute(ForeignAttributes.SCOPE)).toBe(false);
    expect(portalHost?.hasAttribute(ForeignAttributes.SCOPE)).toBe(false);
    expect(attachment.mountElement.parentElement).toBe(container);
    expect(attachment.mountElement.style.display).toBe('contents');

    stylesheets.detach();

    expect(container.contains(attachment.mountElement)).toBe(false);
    expect(document.body.contains(attachment.portalContainer)).toBe(false);
    expect(portalHost && document.body.contains(portalHost)).toBe(false);
  });

  test('copies the html class and data attributes and keeps them in step with the observer', async () => {
    document.documentElement.setAttribute('class', 'dark');
    document.documentElement.setAttribute('data-theme', 'night');
    const container = document.body.appendChild(document.createElement('div'));
    const stylesheets = new ForeignStylesheets({ name: 'themed', expose: './app' });

    const { mountElement, portalContainer } = await stylesheets.attach({ container });

    expect(mountElement.getAttribute('class')).toBe('dark');
    expect(mountElement.getAttribute('data-theme')).toBe('night');
    expect(mountElement.getAttribute(ForeignAttributes.SCOPE)).toBe('themed');
    expect(portalContainer.getAttribute(ForeignAttributes.SCOPE)).toBe('themed');
    expect(portalContainer.getAttribute('class')).toBe('dark');

    document.documentElement.setAttribute('class', 'light');
    document.documentElement.removeAttribute('data-theme');
    await tick();

    expect(mountElement.getAttribute('class')).toBe('light');
    expect(mountElement.hasAttribute('data-theme')).toBe(false);
    expect(portalContainer.getAttribute('class')).toBe('light');
    expect(mountElement.getAttribute(ForeignAttributes.SCOPE)).toBe('themed');

    stylesheets.detach();
  });

  test('adds no link when the build lists no stylesheet', async () => {
    const before = document.head.querySelectorAll('link').length;
    const stylesheets = new ForeignStylesheets({ name: 'dev', expose: './app' });

    await stylesheets.attach({
      container: document.body.appendChild(document.createElement('div')),
    });

    expect(document.head.querySelectorAll('link').length).toBe(before);
    expect(ForeignStylesheets.holders({ name: 'dev', expose: './app' })).toBe(1);

    stylesheets.detach();
  });

  test('does not share the links of two remotes with different names', async () => {
    publish({ name: 'alpha', expose: './app', urls: ['/alpha.css'] });
    publish({ name: 'beta', expose: './app', urls: ['/beta.css'] });
    const alpha = new ForeignStylesheets({ name: 'alpha', expose: './app' });
    const beta = new ForeignStylesheets({ name: 'beta', expose: './app' });

    await alpha.attach({ container: document.body.appendChild(document.createElement('div')) });
    await beta.attach({ container: document.body.appendChild(document.createElement('div')) });

    alpha.detach();

    expect(listSheets({ href: '/alpha.css' }).length).toBe(0);
    expect(listSheets({ href: '/beta.css' }).length).toBe(1);
    expect(ForeignStylesheets.holders({ name: 'alpha', expose: './app' })).toBe(0);
    expect(ForeignStylesheets.holders({ name: 'beta', expose: './app' })).toBe(1);

    beta.detach();
  });

  test('detaching twice releases only once', async () => {
    publish({ name: 'twice', expose: './app', urls: ['/twice.css'] });
    const first = new ForeignStylesheets({ name: 'twice', expose: './app' });
    const second = new ForeignStylesheets({ name: 'twice', expose: './app' });
    await first.attach({ container: document.body.appendChild(document.createElement('div')) });
    await second.attach({ container: document.body.appendChild(document.createElement('div')) });

    first.detach();
    first.detach();

    expect(ForeignStylesheets.holders({ name: 'twice', expose: './app' })).toBe(1);
    expect(listSheets({ href: '/twice.css' }).length).toBe(1);

    second.detach();
    second.detach();

    expect(ForeignStylesheets.holders({ name: 'twice', expose: './app' })).toBe(0);
  });

  test('refuses a second attach while attached and keeps one hold', async () => {
    publish({ name: 'again', expose: './app', urls: ['/again.css'] });
    const stylesheets = new ForeignStylesheets({ name: 'again', expose: './app' });
    await stylesheets.attach({
      container: document.body.appendChild(document.createElement('div')),
    });

    let failure: unknown;

    try {
      await stylesheets.attach({
        container: document.body.appendChild(document.createElement('div')),
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(Error);
    expect(String(Reflect.get(Object(failure), 'message'))).toContain('already attached');
    expect(ForeignStylesheets.holders({ name: 'again', expose: './app' })).toBe(1);
    expect(listSheets({ href: '/again.css' }).length).toBe(1);

    stylesheets.detach();

    expect(ForeignStylesheets.holders({ name: 'again', expose: './app' })).toBe(0);
    expect(listSheets({ href: '/again.css' }).length).toBe(0);
  });

  test('detach during a pending attach leaves no element and no link and rejects', async () => {
    publish({ name: 'pending', expose: './app', urls: ['/pending.css'] });
    const container = document.body.appendChild(document.createElement('div'));
    const stylesheets = new ForeignStylesheets({ name: 'pending', expose: './app' });
    const bodyChildren = document.body.children.length;

    const attaching = stylesheets.attach({ container }).then(
      () => {
        return undefined;
      },
      (error: unknown) => {
        return error;
      },
    );
    stylesheets.detach();
    const failure = await attaching;

    expect(failure).toBeInstanceOf(Error);
    expect(String(Reflect.get(Object(failure), 'message'))).toContain('detached while attaching');
    expect(container.children.length).toBe(0);
    expect(document.body.children.length).toBe(bodyChildren);
    expect(listSheets({ href: '/pending.css' }).length).toBe(0);
    expect(ForeignStylesheets.holders({ name: 'pending', expose: './app' })).toBe(0);
  });

  test('detach with nothing attached is safe', () => {
    const stylesheets = new ForeignStylesheets({ name: 'nothing', expose: './app' });

    stylesheets.detach();

    expect(ForeignStylesheets.holders({ name: 'nothing', expose: './app' })).toBe(0);
  });

  test('loads the own links of two exposes of one name', async () => {
    publish({ name: 'multi', expose: './one', urls: ['/one.css'] });
    publish({ name: 'multi', expose: './two', urls: ['/two.css'] });
    const one = new ForeignStylesheets({ name: 'multi', expose: './one' });
    const two = new ForeignStylesheets({ name: 'multi', expose: './two' });

    await one.attach({ container: document.body.appendChild(document.createElement('div')) });
    await two.attach({ container: document.body.appendChild(document.createElement('div')) });

    expect(listSheets({ href: '/one.css' }).length).toBe(1);
    expect(listSheets({ href: '/two.css' }).length).toBe(1);
    expect(ForeignStylesheets.holders({ name: 'multi', expose: './one' })).toBe(1);
    expect(ForeignStylesheets.holders({ name: 'multi', expose: './two' })).toBe(1);

    one.detach();

    expect(listSheets({ href: '/one.css' }).length).toBe(0);
    expect(listSheets({ href: '/two.css' }).length).toBe(1);

    two.detach();
  });
});
