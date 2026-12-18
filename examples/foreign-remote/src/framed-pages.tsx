import { Link, Outlet } from 'react-router-dom';

export const FramedLayout = () => {
  return (
    <div>
      <nav>
        <Link to="/">Notes</Link> <Link to="/orders">Orders</Link> <Link to="/about">About</Link>
      </nav>
      <Outlet />
    </div>
  );
};

export const Orders = () => {
  return <h2>Orders (framed page)</h2>;
};

export const About = () => {
  return <h2>About (framed page)</h2>;
};
