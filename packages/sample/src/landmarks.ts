/**
 * Public landmarks used as the invented people's "homes" and "workplaces".
 * Every sample person lives at a monument, so no real home is ever modelled.
 */
export interface Landmark {
  name: string;
  lat: number;
  lng: number;
}

export interface City {
  id: string;
  zone: string;
  landmarks: Landmark[];
}

export const CITIES: City[] = [
  {
    id: "delhi",
    zone: "Asia/Kolkata",
    landmarks: [
      { name: "India Gate", lat: 28.612912, lng: 77.22951 },
      { name: "Qutub Minar", lat: 28.524428, lng: 77.185456 },
      { name: "Lotus Temple", lat: 28.553492, lng: 77.258826 },
      { name: "Red Fort", lat: 28.656159, lng: 77.24102 },
      { name: "Humayun's Tomb", lat: 28.593282, lng: 77.25072 },
      { name: "Connaught Place", lat: 28.631451, lng: 77.216667 },
      { name: "Akshardham", lat: 28.612672, lng: 77.277262 },
      { name: "Rashtrapati Bhavan", lat: 28.6143, lng: 77.1995 },
    ],
  },
  {
    id: "mumbai",
    zone: "Asia/Kolkata",
    landmarks: [
      { name: "Gateway of India", lat: 18.921984, lng: 72.834654 },
      { name: "Chhatrapati Shivaji Terminus", lat: 18.93995, lng: 72.8355 },
      { name: "Haji Ali Dargah", lat: 18.9827, lng: 72.8089 },
      { name: "Siddhivinayak Temple", lat: 19.0169, lng: 72.8304 },
      { name: "Juhu Beach", lat: 19.0988, lng: 72.8265 },
      { name: "Bandra Fort", lat: 19.0419, lng: 72.8184 },
    ],
  },
  {
    id: "bengaluru",
    zone: "Asia/Kolkata",
    landmarks: [
      { name: "Vidhana Soudha", lat: 12.9791, lng: 77.5909 },
      { name: "Lalbagh", lat: 12.9507, lng: 77.5848 },
      { name: "Bangalore Palace", lat: 12.9987, lng: 77.592 },
      { name: "ISKCON Rajajinagar", lat: 13.0098, lng: 77.5511 },
      { name: "Ulsoor Lake", lat: 12.9813, lng: 77.6195 },
      { name: "Bull Temple", lat: 12.9423, lng: 77.5682 },
    ],
  },
  {
    id: "hyderabad",
    zone: "Asia/Kolkata",
    landmarks: [
      { name: "Charminar", lat: 17.3616, lng: 78.4747 },
      { name: "Golconda Fort", lat: 17.3833, lng: 78.4011 },
      { name: "Hussain Sagar Buddha", lat: 17.4156, lng: 78.4749 },
      { name: "Cyber Towers", lat: 17.4504, lng: 78.381 },
      { name: "Nehru Zoological Park", lat: 17.3506, lng: 78.4513 },
      { name: "Osmania University Arts College", lat: 17.4136, lng: 78.5286 },
    ],
  },
  {
    id: "london",
    zone: "Europe/London",
    landmarks: [
      { name: "Trafalgar Square", lat: 51.508, lng: -0.128 },
      { name: "British Museum", lat: 51.5194, lng: -0.127 },
      { name: "Tower of London", lat: 51.5081, lng: -0.0759 },
      { name: "Speakers' Corner", lat: 51.5122, lng: -0.159 },
      { name: "Royal Observatory Greenwich", lat: 51.4769, lng: -0.0005 },
      { name: "Kew Gardens", lat: 51.4787, lng: -0.2956 },
    ],
  },
];
