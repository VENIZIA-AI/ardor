import { AdminApp } from '#src/modules/admin/app';
import { AdminApplication } from '#src/modules/admin/application';
import { ForeignApplication } from '@venizia/ardor/remote';
import { ForeignReact } from '@venizia/ardor/remote/react';

export default ForeignApplication.fromArdor({
  name: 'admin',
  expose: './application',
  createApplication: () => {
    return new AdminApplication();
  },
  render: ForeignReact.render({
    component: ({ basePath, props }) => {
      return <AdminApp basePath={basePath} props={props} />;
    },
  }),
});
