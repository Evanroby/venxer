const fs = require('node:fs');

const CONSOLE = 3;
const WINDOWS = 2;

// Flips the PE "subsystem" field so Windows starts the exe without opening a terminal.
function setSubsystem(file, subsystem = WINDOWS) {
	const fd = fs.openSync(file, 'r+');
	try {
		const read = (position, length) => {
			const buffer = Buffer.alloc(length);
			if (fs.readSync(fd, buffer, 0, length, position) !== length) throw new Error(`${file} is not a valid exe`);
			return buffer;
		};
		if (read(0, 2).toString('latin1') !== 'MZ') throw new Error(`${file} is not a Windows exe`);
		const header = read(0x3c, 4).readUInt32LE(0);
		if (read(header, 4).toString('latin1') !== 'PE\0\0') throw new Error(`${file} has no PE header`);
		// The field sits 68 bytes into the optional header, for both 32 and 64 bit exes.
		const position = header + 24 + 68;
		const previous = read(position, 2).readUInt16LE(0);
		const value = Buffer.alloc(2);
		value.writeUInt16LE(subsystem);
		fs.writeSync(fd, value, 0, 2, position);
		return previous;
	} finally {
		fs.closeSync(fd);
	}
}

module.exports = { setSubsystem, CONSOLE, WINDOWS };
