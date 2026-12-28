import { Star } from "lucide-react";
import { Card, CardContent, CardFooter, CardHeader } from "./ui/card";
import { Link } from "react-router-dom";

interface CourseCardProps {
  id: string;
  slug: string;
  title: string;
  instructor: string;
  thumbnail: string;
  price?: number;
  rating?: number;
  reviewsCount?: number;
}

export function CourseCard({ slug, title, instructor, thumbnail, price, rating, reviewsCount }: CourseCardProps) {
  const safePrice = Number(price) || 0;
  const safeRating = Number(rating) || 0;
  const safeReviewsCount = Number(reviewsCount) || 0;
  const formattedPrice =
    safePrice === 0
      ? "Miễn phí"
      : new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(safePrice);

  return (
    <Link to={`/courses/${slug}`} className="block group">
      <Card className="overflow-hidden h-full flex flex-col hover:shadow-lg transition-all duration-300 border-gray-200">
        <div className="aspect-video w-full overflow-hidden">
          <img
            src={thumbnail}
            alt={title}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        </div>
        <CardHeader className="p-4 pb-2">
          <h3 className="font-bold text-lg line-clamp-2 leading-tight group-hover:text-primary transition-colors">
            {title}
          </h3>
          <p className="text-sm text-muted-foreground mt-1">{instructor}</p>
        </CardHeader>
        <CardContent className="p-4 pt-0 flex-1">
          {safeReviewsCount > 0 ? (
            <div className="flex items-center gap-1 mt-1">
              <span className="font-semibold text-amber-500">{safeRating.toFixed(1)}</span>
              <Star className="w-4 h-4 fill-amber-500 text-amber-500" />
              <span className="text-xs text-muted-foreground ml-1">
                ({safeReviewsCount.toLocaleString()})
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1 mt-1">
              <Star className="w-3.5 h-3.5 text-slate-300" />
              <span className="text-xs text-slate-400 font-medium">Chưa có đánh giá</span>
            </div>
          )}
        </CardContent>
        <CardFooter className="p-4 pt-0">
          <div className="font-bold text-lg">{formattedPrice}</div>
        </CardFooter>
      </Card>
    </Link>
  );
}
