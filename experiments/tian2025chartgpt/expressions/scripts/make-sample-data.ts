// Generates the bundled sample tables (data/tables/*.csv). Deterministic.
import { writeFileSync } from 'node:fs';

let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
const round = (x: number, d = 0) => Math.round(x * 10 ** d) / 10 ** d;

function csv(rows: Record<string, unknown>[]) {
  const cols = Object.keys(rows[0]);
  return [cols.join(','), ...rows.map((r) => cols.map((c) => String(r[c])).join(','))].join('\n') + '\n';
}

// cars
const makes = ['Ford', 'Chevrolet', 'Toyota', 'Honda', 'Datsun', 'Volkswagen', 'BMW', 'Fiat', 'Mazda', 'Peugeot', 'Volvo', 'Dodge'];
const originOf: Record<string, string> = {
  Ford: 'USA', Chevrolet: 'USA', Dodge: 'USA', Toyota: 'Japan', Honda: 'Japan', Datsun: 'Japan', Mazda: 'Japan',
  Volkswagen: 'Europe', BMW: 'Europe', Fiat: 'Europe', Peugeot: 'Europe', Volvo: 'Europe',
};
const cars = Array.from({ length: 60 }, (_, i) => {
  const make = pick(makes);
  const cyl = originOf[make] === 'USA' ? pick([4, 6, 8, 8]) : pick([4, 4, 4, 6]);
  const hp = round(cyl * 14 + rand() * 40 + 20);
  const year = 1970 + Math.floor(rand() * 13);
  return {
    Name: `${make} Model ${i + 1}`,
    Make: make,
    Origin: originOf[make],
    Year: year,
    Cylinders: cyl,
    Horsepower: hp,
    Weight: round(1600 + cyl * 300 + rand() * 600),
    MPG: round(48 - hp * 0.15 - cyl * 0.8 + (year - 1970) * 0.5 + rand() * 4, 1),
  };
});
writeFileSync('data/tables/cars.csv', csv(cars));

// sales
const regions = ['North', 'South', 'East', 'West'];
const products = ['Laptop', 'Tablet', 'Phone'];
const sales: Record<string, unknown>[] = [];
for (let m = 0; m < 12; m++)
  for (const r of regions)
    for (const p of products) {
      const units = Math.round(50 + rand() * 150 + (p === 'Phone' ? 80 : 0) + m * 4);
      const price = p === 'Laptop' ? 900 : p === 'Tablet' ? 400 : 600;
      sales.push({ Month: `2024-${String(m + 1).padStart(2, '0')}-01`, Region: r, Product: p, Units: units, Revenue: units * price });
    }
writeFileSync('data/tables/sales.csv', csv(sales));

// employees
const depts = ['Engineering', 'Sales', 'Marketing', 'Finance', 'Support'];
const cities = ['Amsterdam', 'Berlin', 'London', 'Paris'];
const first = ['Ana', 'Ben', 'Chen', 'Dara', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jo', 'Kim', 'Lou', 'Mo', 'Nia', 'Oz', 'Pia'];
const employees = Array.from({ length: 48 }, (_, i) => {
  const d = pick(depts);
  return {
    Name: `${pick(first)} ${String.fromCharCode(65 + (i % 26))}.`,
    Department: d,
    City: pick(cities),
    Age: 22 + Math.floor(rand() * 40),
    Salary: Math.round((d === 'Engineering' ? 70000 : d === 'Finance' ? 65000 : 50000) + rand() * 40000),
    HireYear: 2010 + Math.floor(rand() * 15),
  };
});
writeFileSync('data/tables/employees.csv', csv(employees));
console.log('wrote', cars.length, sales.length, employees.length);
