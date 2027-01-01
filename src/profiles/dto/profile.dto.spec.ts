import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { UpdateProfileDto } from "./profile.dto";

const errorsFor = async (body: Record<string, unknown>) =>
	validate(plainToInstance(UpdateProfileDto, body), {
		whitelist: true,
		forbidNonWhitelisted: true,
	});

describe("UpdateProfileDto timezone", () => {
	it("rejects an unknown IANA time zone", async () => {
		const errors = await errorsFor({ timezone: "Mars/Olympus" });
		expect(errors).toHaveLength(1);
		expect(errors[0].property).toBe("timezone");
		expect(errors[0].constraints).toEqual({
			isTimeZone: "timezone must be a valid IANA time zone",
		});
	});

	it("accepts a valid IANA time zone", async () => {
		expect(await errorsFor({ timezone: "America/Mexico_City" })).toHaveLength(0);
	});

	it("accepts an omitted time zone", async () => {
		expect(await errorsFor({ firstName: "Ana" })).toHaveLength(0);
	});
});
