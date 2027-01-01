import { registerDecorator, type ValidationOptions } from "class-validator";
import { resolveTimeZone } from "../utils/timezone.util";

/** Valid when the value is an IANA time zone the runtime recognizes (e.g. America/Mexico_City). */
export function IsTimeZone(validationOptions?: ValidationOptions): PropertyDecorator {
	return (target: object, propertyName: string | symbol) => {
		registerDecorator({
			name: "isTimeZone",
			target: target.constructor,
			propertyName: propertyName.toString(),
			options: {
				message: `${propertyName.toString()} must be a valid IANA time zone`,
				...validationOptions,
			},
			validator: {
				validate: (value: unknown) => typeof value === "string" && resolveTimeZone(value) === value,
			},
		});
	};
}
