import { createRoot } from 'react-dom/client';
import Lanyard from '../components/Lanyard.jsx';

const stage = document.querySelector('#home-lanyard');
if (stage) {
  createRoot(stage).render(
    <Lanyard frontImage="Assets/photos/lanyard.webp" backImage="card-back.png" strapImage="band.png" />
  );
}
